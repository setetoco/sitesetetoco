// @vitest-environment node
import { createLocalReq } from 'payload'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { checkoutStatusReader } from '@/lib/checkout/status'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import {
  checkPreviousAttempts,
  confirmHeldRefund,
  previousAttemptsOf,
} from '@/payments/mercadopago/initiate/previousAttempts'
import { runPaymentCheck } from '@/payments/jobs/paymentCheck'
import { lastRead, NOT_FOUND_IN_MP, settlePayment } from '@/payments/mercadopago/settle'
import type { Order, Transaction, User } from '@/payload-types'

import {
  age,
  APPROVED,
  buyer,
  CARD,
  fakeGateway,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  PURCHASED,
  recentPix,
  REFUSED_UNCONFIRMED,
  refusedConfirming,
  setupInitiateTests,
} from '../helpers/mercadopagoInitiate'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * O campo "Pedido" da tentativa, preenchido à mão no painel (D-0099): ele nunca libera cobrança nova. A
 * loja lê o Mercado Pago e só liga o pagamento ao pedido se a cliente e o valor forem os mesmos; senão,
 * barra e avisa o dono.
 */

let calls: Knobs['calls']
let events: Knobs['events']
let getPaid: Knobs['getPaid']
let search: Knobs['search']
let cancelPaid: Knobs['cancelPaid']
setupInitiateTests({
  calls: [() => calls, (v) => (calls = v)],
  events: [() => events, (v) => (events = v)],
  getPaid: [() => getPaid, (v) => (getPaid = v)],
  search: [() => search, (v) => (search = v)],
  cancelPaid: [() => cancelPaid, (v) => (cancelPaid = v)],
})
beforeEach(async () => {
  await clearPaymentJobs(payload)
  await payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  })
})

const REFUNDED = { status: 'refunded', status_detail: 'refunded' }
const DISPUTED = { status: 'charged_back', status_detail: 'in_process' }
const IN_REVIEW = { status: 'in_process', status_detail: 'in_review' }
const REFUSED = { status: 'rejected', status_detail: 'cc_rejected_other_reason' }
const PARTIAL = { ...APPROVED, status_detail: 'partially_refunded', partially_refunded: true }
const WRONG_AMOUNT = { transaction_amount: 99 }

const localReq = () => createLocalReq({}, payload)
const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
const reloadOrder = (id: number) => payload.findByID({ collection: 'orders', id, depth: 0 })
const purchased = async (cart: number) =>
  Boolean((await payload.findByID({ collection: 'carts', id: cart, depth: 0 })).purchasedAt)
const orderCount = async () => (await payload.count({ collection: 'orders' })).totalDocs
/** O dono preenche o campo no painel. */
const fill = (id: number, order: number) =>
  payload.update({ collection: 'transactions', id, data: { order } })

let otherSeq = 0
const otherCustomer = (): Promise<User> =>
  payload.create({
    collection: 'users',
    data: {
      email: `outra-${Date.now()}-${++otherSeq}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
  })

/** O pedido que o dono criou à mão, desta cliente e com o valor dado (em centavos). */
const handOrder = (amount: number, change: Partial<Order> = {}) =>
  payload.create({
    collection: 'orders',
    data: {
      customer: buyer.id,
      amount,
      currency: 'BRL',
      status: 'processing',
      items: [{ product: productID, quantity: 2, title: 'Vela', unitPrice: 5000 }],
      ...change,
    } as never,
  })

type Way = 'pix' | 'master'
type Shape = {
  way?: Way
  status?: Transaction['status']
  paymentIssue?: Transaction['paymentIssue']
  /** Sem o id do pagamento gravado: só a busca pela referência o acha. */
  withoutId?: boolean
  detail?: string
  minutesAgo?: number
}

/** Uma tentativa no estado dado, e o que o Mercado Pago responde dela (`answer` troca a resposta). */
async function attempt(mp: Partial<PaymentResponse> | Error, shape: Shape = {}) {
  const { way = 'pix', status = 'pending', paymentIssue, withoutId, detail, minutesAgo } = shape
  const { cart, old, paymentId } = await recentPix(PIX_PENDING)
  const base = {
    ...((await getPaid(paymentId)) as PaymentResponse),
    payment_method_id: way,
  } as PaymentResponse
  let now: PaymentResponse | Error = mp instanceof Error ? mp : { ...base, ...mp }
  getPaid = async () => {
    if (now instanceof Error) throw now
    return now
  }
  search = async () => {
    if (now instanceof Error) throw now
    return [now]
  }
  await payload.db.updateOne({
    collection: 'transactions',
    where: { id: { equals: old.id } },
    data: {
      status,
      ...(paymentIssue ? { paymentIssue } : {}),
      mercadopago: {
        paymentMethodId: way,
        ...(withoutId ? { paymentId: null } : {}),
        ...(detail ? { statusDetail: detail } : {}),
      },
    },
  })
  if (minutesAgo) await age(old.id, minutesAgo)
  await clearPaymentJobs(payload)
  events = []
  const read = () => now as PaymentResponse
  return {
    cart,
    old,
    paymentId,
    read,
    answer: (change: Partial<PaymentResponse> | Error) =>
      (now = change instanceof Error ? change : { ...base, ...change }),
    /** O aviso do Mercado Pago, como o webhook o aplica. */
    notify: async () => {
      const result = await settlePayment(await localReq(), read())
      await confirmHeldRefund(await localReq(), fakeGateway(), read())
      return result
    },
  }
}

/** "Pagar" de novo, por cartão e por Pix: a resposta é a dada, e nada chega a ser cobrado. */
async function expectNoCharge(cart: Parameters<typeof initiateOn>[0], result: unknown) {
  const charged = calls.length
  for (const way of [CARD, PIX]) {
    expect((await initiateOn(cart, way)).result).toEqual(result)
  }
  expect(calls).toHaveLength(charged)
}
const ALREADY_BOUGHT = { error: true, status: 409, message: PURCHASED }

/** O painel, com o dono logado, salva por cima a tela que abriu antes (`stale`), com o que ele mudou. */
async function saveFromPanel(stale: Transaction, change: Partial<Transaction>) {
  const { history: _h, id, createdAt: _c, updatedAt: _u, ...form } = stale
  const admin = { ...buyer, collection: 'users' as const, roles: ['admin'] as User['roles'] }
  await payload.update({
    collection: 'transactions',
    id,
    data: { ...form, ...change } as never,
    user: admin,
  })
}

/** O dono mexe no campo entre a leitura da tentativa e a gravação que a liga ao pedido. */
function changeWhileLinking(id: number, order: number | null) {
  const updateOne = payload.db.updateOne.bind(payload.db)
  let changed = false
  vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
    if (!changed && args.collection === 'transactions' && args.data.status === 'succeeded') {
      changed = true
      await payload.update({ collection: 'transactions', id, data: { order } })
    }
    return updateOne(args)
  })
  return () => changed
}

/** O que a tela da compra mostra à cliente. */
const screen = async (tx: Transaction) =>
  checkoutStatusReader({ gateway: fakeGateway, now: () => Date.now() })(
    payload,
    tx.mercadopago!.reference!,
    buyer.id,
  )

/** Ligada: a tentativa paga com aquele pedido, o carrinho comprado, um aviso, nenhum pedido novo. */
async function expectLinked(
  { old, cart, paymentId }: Pick<Awaited<ReturnType<typeof attempt>>, 'old' | 'cart' | 'paymentId'>,
  order: number,
) {
  const after = await reload(old.id)
  expect(after).toMatchObject({ status: 'succeeded', order, mercadopago: { paymentId } })
  expect(await purchased(cart.id)).toBe(true)
  // É por ela que "Meus pedidos" sabe a forma e o total pago.
  expect((await reloadOrder(order)).transactions?.[0]).toBe(old.id)
  expect(await queuedOwnerAlerts(payload)).toEqual([
    { kind: 'aprovado-com-pedido', order, transaction: old.id, payment: paymentId },
  ])
}

const WAYS = [
  ['cartão', 'master'],
  ['Pix', 'pix'],
] as const

describe.each(WAYS)('%s: o campo preenchido antes da aprovação', (_name, way) => {
  test.each([
    ['pendente', { status: 'pending' }],
    ['pendente em análise longa', { status: 'pending', paymentIssue: 'análise longa' }],
    ['vencida', { status: 'expired' }],
    ['cancelada', { status: 'cancelled' }],
    ['estornada', { status: 'refunded' }],
    ['recusada', { status: 'failed' }],
    [
      'fechada sem nada no Mercado Pago',
      { status: 'failed', detail: NOT_FOUND_IN_MP, withoutId: true, minutesAgo: 5 },
    ],
  ] as [string, Shape][])(
    '%s, e o aviso chega aprovado → a compra é daquele pedido',
    async (_n, shape) => {
      const a = await attempt(APPROVED, { ...shape, way })
      const order = await handOrder(a.old.amount!)
      await fill(a.old.id, order.id)
      const before = await orderCount()
      expect(await a.notify()).toBe('order-created')
      expect(await a.notify()).toBe('already-settled')
      await expectLinked(a, order.id)
      expect(await orderCount()).toBe(before)
      expect(await screen(a.old)).toMatchObject({ estado: 'pago' })
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
    },
  )

  test.each([
    ['pendente', { status: 'pending', minutesAgo: 5 }],
    ['vencida há mais de um dia', { status: 'expired', minutesAgo: 3 * 24 * 60 }],
    ['recusada', { status: 'failed' }],
    [
      'fechada sem nada no Mercado Pago',
      { status: 'failed', detail: NOT_FOUND_IN_MP, withoutId: true, minutesAgo: 5 },
    ],
  ] as [string, Shape][])(
    '%s, e o aviso se perdeu: o "Pagar" acha a aprovação, responde "já comprado" e não cobra',
    async (_n, shape) => {
      const a = await attempt(APPROVED, { ...shape, way })
      const order = await handOrder(a.old.amount!)
      await fill(a.old.id, order.id)
      if (shape.minutesAgo) {
        await payload.db.updateOne({
          collection: 'transactions',
          where: { id: { equals: a.old.id } },
          data: { updatedAt: new Date(Date.now() - shape.minutesAgo * 60_000).toISOString() },
        })
      }
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
      await expectLinked(a, order.id)
    },
  )
})

describe.each(WAYS)('%s: o campo preenchido depois da aprovação', (_name, way) => {
  test.each([
    ['aprovado depois de encerrada', { status: 'expired' }, {}],
    ['valor diferente, pendente', { status: 'pending' }, WRONG_AMOUNT],
    ['valor diferente, encerrada', { status: 'cancelled' }, WRONG_AMOUNT],
    [
      'valor diferente, sem o id gravado',
      { status: 'pending', withoutId: true, minutesAgo: 5 },
      WRONG_AMOUNT,
    ],
  ] as [string, Shape, Partial<PaymentResponse>][])(
    '%s → o "Pagar" liga ao pedido do mesmo valor, responde "já comprado" e não cobra',
    async (_n, shape, change) => {
      const a = await attempt({ ...APPROVED, ...change }, { ...shape, way })
      await a.notify()
      expect((await reload(a.old.id)).paymentIssue).toBeTruthy()
      await clearPaymentJobs(payload)
      const order = await handOrder(change.transaction_amount ? 9900 : a.old.amount!)
      await fill(a.old.id, order.id)
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
      await expectLinked(a, order.id)
      expect((await screen(a.old))?.estado).toBe('pago')
      // O mesmo aviso de novo não marca nem avisa outra vez.
      expect(await a.notify()).toBe('already-settled')
      await expectLinked(a, order.id)
    },
  )

  test('2 leituras ao mesmo tempo → um aviso só', async () => {
    const a = await attempt(APPROVED, { status: 'expired', way })
    const order = await handOrder(a.old.amount!)
    await fill(a.old.id, order.id)
    const settle = async () => settlePayment(await localReq(), a.read())
    const results = await Promise.all([settle(), settle()])
    expect(results.toSorted()).toEqual(['already-settled', 'order-created'])
    await expectLinked(a, order.id)
  })

  test('valor diferente sem o id gravado, e a conferência seguinte tira a marca: o pedido é dele', async () => {
    const shape = { status: 'pending', withoutId: true, minutesAgo: 5, way } as const
    const a = await attempt({ ...APPROVED, ...WRONG_AMOUNT }, shape)
    await a.notify()
    await fill(a.old.id, (await handOrder(9900)).id)
    await a.notify()
    expect(await reload(a.old.id)).toMatchObject({
      status: 'succeeded',
      paymentIssue: 'valor diferente',
    })
    await runPaymentCheck(await localReq(), fakeGateway(), { scope: { id: { equals: a.old.id } } })
    expect((await reload(a.old.id)).paymentIssue ?? null).toBeNull()
  })

  test('a tela que confere o pagamento anterior → comprado', async () => {
    const a = await attempt(APPROVED, { status: 'expired', way })
    await a.notify()
    await fill(a.old.id, (await handOrder(a.old.amount!)).id)
    const req = await localReq()
    const found = await previousAttemptsOf(req, a.cart.id)
    expect(await checkPreviousAttempts(req, fakeGateway(), found)).toBe('comprado')
  })

  test('a conferência periódica liga sozinha', async () => {
    const a = await attempt(APPROVED, { status: 'expired', way })
    await a.notify()
    await clearPaymentJobs(payload)
    const order = await handOrder(a.old.amount!)
    await fill(a.old.id, order.id)
    await runPaymentCheck(await localReq(), fakeGateway(), { scope: { id: { equals: a.old.id } } })
    await expectLinked(a, order.id)
  })

  test('com parte do valor já devolvida → a compra é daquele pedido, que ganha a marca', async () => {
    const a = await attempt(PARTIAL, { status: 'pending', way, minutesAgo: 5 })
    const order = await handOrder(a.old.amount!)
    await fill(a.old.id, order.id)
    await expectNoCharge(a.cart, ALREADY_BOUGHT)
    expect(await reload(a.old.id)).toMatchObject({ status: 'succeeded', order: order.id })
    expect((await reloadOrder(order.id)).paymentIssue).toBe('estorno parcial')
  })
})

describe.each(WAYS)('%s: o campo preenchido no mesmo instante da aprovação', (_name, way) => {
  test('a tela velha gravada por cima, e parte do valor já tinha voltado → a mesma leitura devolve o pedido e o marca', async () => {
    const a = await attempt(APPROVED, { way })
    expect(await a.notify()).toBe('order-created')
    const born = (await reload(a.old.id)).order as number
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: a.old.id } },
      data: { status: 'pending', order: null },
    })
    a.answer(PARTIAL)
    await a.notify()
    expect(await reload(a.old.id)).toMatchObject({ status: 'succeeded', order: born })
    expect((await reloadOrder(born)).paymentIssue).toBe('estorno parcial')
  })

  test('salvo entre a leitura e a gravação do aviso → a compra é daquele pedido, sem outro', async () => {
    const a = await attempt(APPROVED, { way })
    const order = await handOrder(a.old.amount!)
    const before = await orderCount()
    const updateOne = payload.db.updateOne.bind(payload.db)
    let filled = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (!filled && args.collection === 'transactions' && args.data.status === 'processing') {
        filled = true
        await fill(a.old.id, order.id)
      }
      return updateOne(args)
    })
    expect(await a.notify()).toBe('order-created')
    expect(filled).toBe(true)
    await expectLinked(a, order.id)
    expect(await orderCount()).toBe(before)
    await expectNoCharge(a.cart, ALREADY_BOUGHT)
  })

  test.each([
    ['o pedido certo', true],
    ['um pedido de outra cliente', false],
  ])(
    'o painel salva a tela velha por cima da aprovação, com %s → nada novo é cobrado, e a leitura seguinte conserta',
    async (_n, right) => {
      const a = await attempt(APPROVED, { way })
      const stale = await reload(a.old.id)
      const hand = await handOrder(
        a.old.amount!,
        right ? {} : { customer: (await otherCustomer()).id },
      )
      expect(await a.notify()).toBe('order-created')
      const born = (await reload(a.old.id)).order as number
      const { history: _h, id: _i, createdAt: _c, updatedAt: _u, ...form } = stale
      await payload.update({
        collection: 'transactions',
        id: a.old.id,
        data: { ...form, order: hand.id } as never,
      })
      expect((await reload(a.old.id)).status).toBe('pending')
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
      await a.notify()
      // O pedido que nasceu do pagamento é o dele, e o estoque já baixou: nenhum aviso para ajustá-lo.
      expect(await reload(a.old.id)).toMatchObject({ status: 'succeeded', order: born })
      expect(await queuedOwnerAlerts(payload)).toEqual([])
    },
  )

  test.each([
    ['trocado por outro pedido certo', true],
    ['limpo', false],
  ])(
    '%s bem na hora de ligar → nada é cobrado, e a tentativa seguinte resolve',
    async (_n, swap) => {
      const a = await attempt(APPROVED, { way, minutesAgo: 5 })
      await fill(a.old.id, (await handOrder(a.old.amount!)).id)
      const other = swap ? (await handOrder(a.old.amount!)).id : null
      const changed = changeWhileLinking(a.old.id, other)
      const charged = calls.length
      expect((await initiateOn(a.cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
      expect(changed()).toBe(true)
      expect(calls).toHaveLength(charged)
      vi.restoreAllMocks()
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
      expect((await reload(a.old.id)).status).toBe('succeeded')
      if (other) expect((await reload(a.old.id)).order).toBe(other)
    },
  )

  test('o dono limpa o campo numa tela aberta antes da marca → a marca fica, e nada é cobrado', async () => {
    const a = await attempt(APPROVED, { way, status: 'failed' })
    await fill(a.old.id, (await handOrder(a.old.amount! + 1)).id)
    const stale = await reload(a.old.id)
    await a.notify()
    await saveFromPanel(stale, { order: null })
    expect(await reload(a.old.id)).toMatchObject({
      order: null,
      paymentIssue: 'aprovado sem pedido',
      mercadopago: { statusDetail: 'accredited' },
    })
    await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
  })

  test.each([
    ['pendente, sem o pedido', 'pending', null],
    ['pendente, com outro pedido', 'pending', 'outro'],
    ['vencida, com o pedido', 'expired', 'mesmo'],
    ['cancelada, com o pedido', 'cancelled', 'mesmo'],
  ] as const)(
    'o dono salva a tela aberta antes da ligação (%s) → o painel recusa e diz por quê, e a paga segue paga',
    async (_n, status, sent) => {
      const a = await attempt(APPROVED, { way, status })
      const order = await handOrder(a.old.amount!)
      const stale = await reload(a.old.id)
      await fill(a.old.id, order.id)
      expect(await a.notify()).toBe('order-created')
      const chosen = sent === 'outro' ? (await handOrder(a.old.amount!)).id : order.id
      await expect(saveFromPanel(stale, { order: sent ? chosen : null })).rejects.toThrow(
        `Esta tentativa já está paga, com o pedido nº ${order.id}.`,
      )
      expect(await reload(a.old.id)).toMatchObject({ status: 'succeeded', order: order.id })
      const paid = await reload(a.old.id)
      // Também na tela já atualizada: o pedido dela foi conferido com o pagamento.
      const another = await handOrder(a.old.amount!)
      await expect(saveFromPanel(paid, { order: another.id })).rejects.toThrow('já está paga')
      // O resto dela segue podendo mudar.
      await saveFromPanel(paid, { customerEmail: 'novo@exemplo.com.br' })
      // E o "Editar vários", que manda só o campo mudado.
      const admin = { ...buyer, collection: 'users' as const, roles: ['admin'] as User['roles'] }
      const data = { customerEmail: 'outro@exemplo.com.br' }
      await payload.update({ collection: 'transactions', id: a.old.id, data, user: admin })
      expect((await reload(a.old.id)).customerEmail).toBe(data.customerEmail)
      expect(await a.notify()).toBe('already-settled')
      await expectNoCharge(a.cart, ALREADY_BOUGHT)
    },
  )

  test('salvo entre a conferência e a criação da cobrança → nada é cobrado', async () => {
    // Vencida há mais de um dia, sem marca: a conferência de antes de cobrar não a lê.
    const a = await attempt(PIX_PENDING, { way: 'pix' })
    const closed = await payload.create({
      collection: 'transactions',
      data: {
        customer: buyer.id,
        amount: a.old.amount,
        currency: 'BRL',
        cart: a.cart.id,
        paymentMethod: 'mercadopago',
        status: 'failed',
        items: a.old.items?.map(({ id: _id, ...item }) => item),
        mercadopago: {
          reference: crypto.randomUUID(),
          paymentId: `${Date.now()}99`,
          paymentMethodId: way,
        },
      } as never,
    })
    const order = await handOrder(a.old.amount!)
    const cancel = cancelPaid
    cancelPaid = async (id) => {
      const done = await cancel(id)
      await fill(closed.id, order.id)
      return done
    }
    const charged = calls.length
    expect((await initiateOn(a.cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(charged)
  })
})

describe('o pedido não é deste pagamento: não liga, não mostra, barra e avisa', () => {
  const WRONG: [string, (amount: number) => Promise<Order>][] = [
    [
      'de outra cliente',
      async (amount) => handOrder(amount, { customer: (await otherCustomer()).id }),
    ],
    ['de outro valor', (amount) => handOrder(amount + 1)],
    [
      'sem conta de cliente',
      (amount) => handOrder(amount, { customer: null, customerEmail: 'x@exemplo.com.br' }),
    ],
    ['cancelado', (amount) => handOrder(amount, { status: 'cancelled' })],
    ['já estornado', (amount) => handOrder(amount, { paymentIssue: 'estornado' })],
    [
      'já pago por outro pagamento',
      async (amount) => {
        const order = await handOrder(amount)
        await payload.create({
          collection: 'transactions',
          data: {
            customer: buyer.id,
            amount,
            currency: 'BRL',
            paymentMethod: 'mercadopago',
            status: 'succeeded',
            order: order.id,
            mercadopago: { reference: crypto.randomUUID(), paymentId: `${Date.now()}98` },
          } as never,
        })
        return order
      },
    ],
  ]
  const CASES = WRONG.flatMap(([name, make]) =>
    WAYS.flatMap(([label, way]) =>
      (['pending', 'expired', 'failed'] as const).map(
        (status) => [name, label, status, way, make] as const,
      ),
    ),
  )

  test.each(CASES)('%s (%s, %s)', async (_n, _l, status, way, make) => {
    const a = await attempt(APPROVED, { status, way })
    const order = await make(a.old.amount!)
    const issue = order.paymentIssue ?? null
    await fill(a.old.id, order.id)
    const before = await orderCount()
    expect(await a.notify()).toBe('ignored')
    await a.notify()
    expect(await reload(a.old.id)).toMatchObject({ status, paymentIssue: 'aprovado sem pedido' })
    expect(await purchased(a.cart.id)).toBe(false)
    expect(await orderCount()).toBe(before)
    expect((await reloadOrder(order.id)).paymentIssue ?? null).toBe(issue)
    // A cliente vê que a loja confere, e nada do pedido.
    expect(await screen(a.old)).toEqual({ estado: 'conferindo' })
    await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'pedido-nao-confere', order: order.id, transaction: a.old.id, payment: a.paymentId },
    ])
    // Reembolsada inteira: a cliente volta a comprar, e o pedido da outra compra não ganha marca.
    a.answer(REFUNDED)
    expect((await initiateOn(a.cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect((await reloadOrder(order.id)).paymentIssue ?? null).toBe(issue)
  })

  test.each(WAYS)(
    '%s: a compra já foi paga por outro pagamento → não liga, e o dono sabe',
    async (_n, way) => {
      const a = await attempt(APPROVED, { status: 'expired', way })
      const bought = await payload.create({
        collection: 'transactions',
        data: {
          customer: buyer.id,
          amount: a.old.amount,
          currency: 'BRL',
          cart: a.cart.id,
          paymentMethod: 'mercadopago',
          status: 'pending',
          items: a.old.items?.map(({ id: _id, ...item }) => item),
          mercadopago: { reference: crypto.randomUUID(), paymentId: `${Date.now()}97` },
        } as never,
      })
      await settlePayment(await localReq(), {
        ...a.read(),
        id: bought.mercadopago!.paymentId!,
        external_reference: bought.mercadopago!.reference!,
      } as PaymentResponse)
      expect(await purchased(a.cart.id)).toBe(true)
      await clearPaymentJobs(payload)
      const order = await handOrder(a.old.amount!)
      await fill(a.old.id, order.id)
      expect(await a.notify()).toBe('ignored')
      expect(await reload(a.old.id)).toMatchObject({
        status: 'expired',
        paymentIssue: 'aprovado sem pedido',
      })
      expect((await reloadOrder(order.id)).transactions ?? []).toEqual([])
      expect(await queuedOwnerAlerts(payload)).toEqual([
        {
          kind: 'pedido-nao-confere',
          order: order.id,
          transaction: a.old.id,
          payment: a.paymentId,
        },
      ])
    },
  )

  test('o mesmo pedido em 2 tentativas, aprovadas ao mesmo tempo → só uma fica com ele', async () => {
    const a = await attempt(APPROVED, { status: 'expired' })
    const paid = a.read()
    const b = await attempt(APPROVED, { status: 'expired' })
    const other = b.read()
    const order = await handOrder(a.old.amount!)
    await fill(a.old.id, order.id)
    await fill(b.old.id, order.id)
    // As 2 conferências antes da 1ª gravação.
    const updateOne = payload.db.updateOne.bind(payload.db)
    let both = () => {}
    const arrived = new Promise<void>((resolve) => (both = resolve))
    let writes = 0
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && args.data.status === 'succeeded') {
        if (++writes === 2) both()
        await arrived
      }
      return updateOne(args)
    })
    const results = await Promise.all([
      settlePayment(await localReq(), paid),
      settlePayment(await localReq(), other),
    ])
    expect(writes).toBe(2)
    expect(results.toSorted()).toEqual(['ignored', 'order-created'])
    const states = [await reload(a.old.id), await reload(b.old.id)]
    expect(states.map((tx) => tx.status).toSorted()).toEqual(['expired', 'succeeded'])
    expect((await queuedOwnerAlerts(payload)).map((alert) => alert.kind).toSorted()).toEqual([
      'aprovado-com-pedido',
      'pedido-nao-confere',
    ])
  })

  test('o dono marca a tentativa como paga por engano (nada foi comprado) → ele consegue voltar atrás', async () => {
    const a = await attempt(REFUSED, { status: 'expired' })
    await fill(a.old.id, (await handOrder(a.old.amount!)).id)
    const before = await reload(a.old.id)
    await saveFromPanel(before, { status: 'succeeded' })
    expect((await initiateOn(a.cart, CARD)).result).toMatchObject({ status: 409 })
    await saveFromPanel(await reload(a.old.id), { status: 'expired' })
    expect((await initiateOn(a.cart, CARD)).result).toMatchObject({ status: 'approved' })
  })

  // O dono usou o outro lado: o campo "Transações" do pedido.
  describe('ligado pelo campo "Transações" do pedido', () => {
    test('com outra tentativa na lista → a paga vai na frente: é a que "Meus pedidos" lê', async () => {
      const other = await attempt(REFUSED, { status: 'failed' })
      const a = await attempt(APPROVED)
      const order = await handOrder(a.old.amount!, { transactions: [other.old.id] })
      await fill(a.old.id, order.id)
      await a.notify()
      await expectLinked(a, order.id)
      expect((await reloadOrder(order.id)).transactions).toEqual([a.old.id, other.old.id])
    })

    test('da mesma cliente e do mesmo valor → a compra é dele: o carrinho, comprado, e um aviso', async () => {
      const a = await attempt(APPROVED)
      const order = await handOrder(a.old.amount!, { transactions: [a.old.id] })
      const before = await orderCount()
      expect(await a.notify()).toBe('order-created')
      await expectLinked(a, order.id)
      expect(await orderCount()).toBe(before)
    })

    test.each([
      ['cancelado', { status: 'cancelled' }],
      ['já devolvido', { paymentIssue: 'estornado' }],
    ] as const)('%s → não liga: nasce o pedido certo', async (_n, change) => {
      const a = await attempt(APPROVED)
      const closed = await handOrder(a.old.amount!, { ...change, transactions: [a.old.id] })
      const before = await orderCount()
      expect(await a.notify()).toBe('order-created')
      const after = await reload(a.old.id)
      expect(after.status).toBe('succeeded')
      expect(after.order).not.toBe(closed.id)
      expect(await orderCount()).toBe(before + 1)
    })

    test('já pago por outro pagamento → não liga: nasce o pedido certo', async () => {
      const first = await attempt(APPROVED)
      expect(await first.notify()).toBe('order-created')
      const paid = (await reload(first.old.id)).order as number
      const a = await attempt(APPROVED)
      await payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: paid } },
        data: { transactions: [first.old.id, a.old.id] },
      })
      expect(await a.notify()).toBe('order-created')
      const after = await reload(a.old.id)
      expect(after.status).toBe('succeeded')
      expect(after.order).not.toBe(paid)
    })

    test('de outra cliente → não liga: nasce o pedido certo', async () => {
      const a = await attempt(APPROVED)
      const wrong = await handOrder(a.old.amount!, {
        customer: (await otherCustomer()).id,
        transactions: [a.old.id],
      })
      const before = await orderCount()
      expect(await a.notify()).toBe('order-created')
      const after = await reload(a.old.id)
      expect(after.status).toBe('succeeded')
      expect(after.order).not.toBe(wrong.id)
      expect(await orderCount()).toBe(before + 1)
    })
  })

  test('já marcada e avisada, e o dono preenche o pedido errado → um aviso novo; outro errado, outro aviso', async () => {
    const a = await attempt(APPROVED, { status: 'expired' })
    await a.notify()
    await clearPaymentJobs(payload)
    const alert = (order: number) => ({
      kind: 'pedido-nao-confere',
      order,
      transaction: a.old.id,
      payment: a.paymentId,
    })
    const first = await handOrder(a.old.amount! + 1)
    await fill(a.old.id, first.id)
    await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(first.id)])
    const second = await handOrder(a.old.amount! + 2)
    await fill(a.old.id, second.id)
    await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(first.id), alert(second.id)])
    // Corrigido o campo, a compra é daquele pedido.
    await clearPaymentJobs(payload)
    const right = await handOrder(a.old.amount!)
    await fill(a.old.id, right.id)
    await expectNoCharge(a.cart, ALREADY_BOUGHT)
    await expectLinked(a, right.id)
  })

  test('reembolsada e aprovada de novo → barra outra vez, também o QR', async () => {
    const a = await attempt(APPROVED, { status: 'expired' })
    await fill(a.old.id, (await handOrder(a.old.amount! + 1)).id)
    await a.notify()
    a.answer(REFUNDED)
    await a.notify()
    expect(await screen(a.old)).toEqual({ estado: 'devolvido' })
    a.answer(APPROVED)
    await a.notify()
    expect((await reload(a.old.id)).mercadopago?.statusDetail).toBe('accredited')
    expect(await screen(a.old)).toEqual({ estado: 'conferindo' })
    await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
  })
})

describe('sem uma aprovação', () => {
  const FILLED: [string, Shape][] = [
    ['pendente', { status: 'pending', minutesAgo: 5 }],
    ['vencida', { status: 'expired' }],
    ['recusada', { status: 'failed' }],
    ['estornada', { status: 'refunded' }],
    ['aprovada sem pedido', { status: 'expired', paymentIssue: 'aprovado sem pedido' }],
    [
      'valor diferente, sem o id',
      { status: 'pending', paymentIssue: 'valor diferente', withoutId: true, minutesAgo: 5 },
    ],
    [
      'fechada sem nada no Mercado Pago',
      { status: 'failed', detail: NOT_FOUND_IN_MP, withoutId: true, minutesAgo: 5 },
    ],
  ]
  async function filled(mp: Partial<PaymentResponse> | Error, shape: Shape) {
    const a = await attempt(mp, shape)
    const order = await handOrder(a.old.amount!)
    await fill(a.old.id, order.id)
    return { ...a, order }
  }
  const byWay = FILLED.flatMap(([name, shape]) =>
    WAYS.map(([label, way]) => [name, label, { ...shape, way }] as const),
  )

  test.each(byWay)(
    '%s (%s): o Mercado Pago não responde → nada é cobrado',
    async (_n, _l, shape) => {
      const { cart } = await filled(new Error('fetch failed'), shape)
      await expectNoCharge(cart, REFUSED_UNCONFIRMED)
    },
  )

  test.each(byWay)('%s (%s): ainda em análise → nada é cobrado', async (_n, _l, shape) => {
    const { cart, old } = await filled(IN_REVIEW, shape)
    const unmarkedOpen = shape.status === 'pending' && !shape.paymentIssue
    await expectNoCharge(
      cart,
      unmarkedOpen ? refusedConfirming(old.mercadopago!.reference!) : REFUSED_UNCONFIRMED,
    )
  })

  test('fechada sem nada no Mercado Pago, e o aviso chega em análise → volta a pendente e segura o carrinho', async () => {
    const { cart, old, notify } = await filled(IN_REVIEW, {
      status: 'failed',
      detail: NOT_FOUND_IN_MP,
      withoutId: true,
      way: 'master',
    })
    await notify()
    expect((await reload(old.id)).status).toBe('pending')
    await expectNoCharge(cart, refusedConfirming(old.mercadopago!.reference!))
  })

  test.each([
    ['recusado', 'failed', REFUSED],
    ['recusado', 'expired', REFUSED],
    ['cancelado', 'cancelled', { status: 'cancelled', status_detail: 'by_collector' }],
    [
      'um Pix vencido',
      'expired',
      { ...PIX_PENDING, date_of_expiration: '2026-01-01T00:00:00.000Z' },
    ],
    ['reembolsado inteiro', 'expired', REFUNDED],
  ] as const)(
    '%s no Mercado Pago (%s aqui) → a cliente volta a comprar',
    async (_n, status, mp) => {
      const { cart } = await filled(mp, { status })
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    },
  )

  test('um Pix que ainda pode ser pago, encerrado aqui → nada é cobrado', async () => {
    const { cart } = await filled(
      { ...PIX_PENDING, date_of_expiration: new Date(Date.now() + 3_600_000).toISOString() },
      { status: 'cancelled' },
    )
    await expectNoCharge(cart, REFUSED_UNCONFIRMED)
  })

  test('nada no Mercado Pago: há menos de 2 min, a busca ainda pode não o achar → nada é cobrado; depois → livre', async () => {
    const { cart, old } = await filled(APPROVED, { status: 'failed', withoutId: true })
    search = async () => []
    await expectNoCharge(cart, REFUSED_UNCONFIRMED)
    await age(old.id, 5)
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('encerrada sem o id nem a referência: a loja não tem como conferir → nada é cobrado', async () => {
    const { cart, old } = await filled(APPROVED, {
      status: 'failed',
      withoutId: true,
      minutesAgo: 5,
    })
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: old.id } },
      data: { mercadopago: { reference: null } },
    })
    await expectNoCharge(cart, REFUSED_UNCONFIRMED)
  })

  // Barrada em qualquer idade: o dono precisa saber.
  test.each([
    ['Pix', 'pix', 24, 'pix-em-analise'],
    ['cartão', 'master', 48, 'cartao-em-analise'],
  ] as const)(
    '%s encerrado aqui e em análise há muito tempo → um aviso ao dono, uma vez',
    async (_n, way, hours, kind) => {
      const { old, paymentId } = await filled(IN_REVIEW, { status: 'expired', way })
      cancelPaid = async () => {
        throw new Error('o Mercado Pago não deixa cancelar')
      }
      const check = async (after: number) =>
        runPaymentCheck(await localReq(), fakeGateway(), {
          scope: { id: { equals: old.id } },
          now: Date.now() + after * 3_600_000,
        })
      await check(hours - 1)
      expect(await queuedOwnerAlerts(payload)).toEqual([])
      await check(hours + 1)
      await check(hours + 2)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind, transaction: old.id, payment: paymentId },
      ])
      expect((await reload(old.id)).status).toBe('expired')
    },
  )

  test('recusado de verdade: a tela diz a recusa, não "não pague de novo"', async () => {
    const { old } = await filled(REFUSED, {
      status: 'failed',
      way: 'master',
      detail: REFUSED.status_detail,
    })
    expect(await screen(old)).toMatchObject({ estado: 'recusado' })
  })

  test('reembolsado inteiro: o pedido certo ganha a marca "estornado", com um aviso só', async () => {
    const { cart, old, order, paymentId } = await filled(REFUNDED, {
      status: 'expired',
      paymentIssue: 'aprovado sem pedido',
    })
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect((await reloadOrder(order.id)).paymentIssue).toBe('estornado')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estornado', order: order.id, transaction: old.id, payment: paymentId },
    ])
  })
})

// Resposta do dono (26/12/2026): o aprovado pode virar pedido, e o alerta do contestado continua.
describe('um pagamento contestado e outro aprovado na mesma compra', () => {
  test('2 aprovados do mesmo valor: um é ligado, e o outro vai ao log como dinheiro sem pedido', async () => {
    const a = await attempt(APPROVED, { withoutId: true, minutesAgo: 5 })
    const second = { ...a.read(), id: `${a.paymentId}2` } as PaymentResponse
    const list = [a.read(), second]
    search = async () => list
    getPaid = async (id) => list.find((p) => String(p.id) === id)!
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: a.old.id } },
      data: { status: 'expired' },
    })
    await fill(a.old.id, (await handOrder(a.old.amount!)).id)
    const error = vi.spyOn(payload.logger, 'error')
    await expectNoCharge(a.cart, ALREADY_BOUGHT)
    expect(error).toHaveBeenCalledWith({
      msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
      paymentId: second.id,
    })
  })

  test('2 aprovados da mesma compra, lidos ao mesmo tempo: um é ligado, e o outro não some', async () => {
    const a = await attempt(APPROVED, { withoutId: true, status: 'expired' })
    const second = { ...a.read(), id: `${a.paymentId}3` } as PaymentResponse
    await fill(a.old.id, (await handOrder(a.old.amount!)).id)
    const updateOne = payload.db.updateOne.bind(payload.db)
    let both = () => {}
    const arrived = new Promise<void>((resolve) => (both = resolve))
    let writes = 0
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && args.data.status === 'succeeded') {
        if (++writes === 2) both()
        await arrived
      }
      return updateOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const results = await Promise.all([
      settlePayment(await localReq(), a.read()),
      settlePayment(await localReq(), second),
    ])
    expect(results.toSorted()).toEqual(['ignored', 'order-created'])
    const linked = (await reload(a.old.id)).mercadopago?.paymentId
    const other = linked === second.id ? a.paymentId : second.id
    expect(error).toHaveBeenCalledWith({
      msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
      paymentId: other,
    })
  })

  test('ligado com valor diferente, e a busca do Mercado Pago não traz nem o próprio pagamento → a marca fica', async () => {
    const shape = { status: 'pending', withoutId: true, minutesAgo: 5 } as const
    const a = await attempt({ ...APPROVED, ...WRONG_AMOUNT }, shape)
    await a.notify()
    await fill(a.old.id, (await handOrder(9900)).id)
    await a.notify()
    search = async () => []
    await runPaymentCheck(await localReq(), fakeGateway(), { scope: { id: { equals: a.old.id } } })
    expect(await reload(a.old.id)).toMatchObject({
      status: 'succeeded',
      paymentIssue: 'valor diferente',
    })
  })

  test('a marca que sai não conta como uma leitura do pagamento do pedido', async () => {
    const { old, wrong, notify } = await both(false)
    Object.assign(wrong, REFUNDED)
    await notify(wrong)
    expect((await reload(old.id)).paymentIssue ?? null).toBeNull()
    expect(await lastRead(await localReq(), old.id)).toBe('approved')
  })

  /** 2 pagamentos na mesma referência, sem o id gravado: o 1º de outro valor, contestado. */
  async function both(fillOrder: boolean) {
    const a = await attempt(APPROVED, { withoutId: true, minutesAgo: 5 })
    const wrong = { ...a.read(), ...WRONG_AMOUNT, id: `${a.paymentId}1` } as PaymentResponse
    const right = { ...a.read(), ...REFUSED } as PaymentResponse
    const list = [wrong, right]
    search = async () => list
    getPaid = async (id) => list.find((p) => String(p.id) === id)!
    const notify = async (p: PaymentResponse) => {
      await settlePayment(await localReq(), p)
      await confirmHeldRefund(await localReq(), fakeGateway(), p)
    }
    await notify(wrong)
    Object.assign(wrong, DISPUTED)
    if (fillOrder) await fill(a.old.id, (await handOrder(a.old.amount!)).id)
    Object.assign(right, APPROVED)
    await notify(right)
    return { ...a, wrong, right, notify }
  }

  test.each([
    ['com o pedido que a loja cria', false],
    ['com o pedido que o dono preencheu', true],
  ])(
    '%s → vira pedido; a marca do contestado fica até ele voltar inteiro',
    async (_n, fillOrder) => {
      const { cart, old, wrong, right, notify } = await both(fillOrder)
      const marked = {
        status: 'succeeded',
        paymentIssue: 'valor diferente',
        mercadopago: { paymentId: String(right.id) },
      }
      expect(await reload(old.id)).toMatchObject(marked)
      for (const status_detail of ['in_process', 'settled', 'reimbursed', 'nova']) {
        Object.assign(wrong, { status_detail })
        await notify(wrong)
        await runPaymentCheck(await localReq(), fakeGateway(), {
          scope: { id: { equals: old.id } },
          now: Date.now() + 20 * 60_000,
        })
        expect(await reload(old.id)).toMatchObject(marked)
      }
      await expectNoCharge(cart, ALREADY_BOUGHT)
      Object.assign(wrong, REFUNDED)
      await notify(wrong)
      const after = await reload(old.id)
      expect(after).toMatchObject({ status: 'succeeded' })
      expect(after.paymentIssue ?? null).toBeNull()
    },
  )
})
