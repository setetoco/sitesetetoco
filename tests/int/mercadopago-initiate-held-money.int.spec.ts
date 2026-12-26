// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { createLocalReq } from 'payload'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { PURCHASED } from '@/payments/mercadopago/amount'
import { settleByReference } from '@/payments/mercadopago/byReference'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import {
  checkPreviousAttempts,
  confirmHeldRefund,
  previousAttemptsOf,
} from '@/payments/mercadopago/initiate/previousAttempts'
import { fromOrder } from '@/payments/mercadopago/orderMapping'
import { closeNotFound, settlePayment, updatePending } from '@/payments/mercadopago/settle'
import { isReleasedMoney, moneyOnHold } from '@/lib/checkout/purchase'
import type { Cart, Transaction } from '@/payload-types'

import {
  age,
  APPROVED,
  CARD,
  databaseError,
  fakeGateway,
  GENERATING,
  initiate,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  recentPix,
  REFUSED_UNCONFIRMED,
  setupInitiateTests,
} from '../helpers/mercadopagoInitiate'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * Dinheiro recebido sem pedido (a tentativa marcada "aprovado sem pedido" ou "valor diferente"):
 * o carrinho não aceita cobrança nova até o Mercado Pago confirmar o reembolso inteiro ou a
 * contestação do pagamento único, ou até o dono preencher o pedido da tentativa no painel.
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
/** O MP falso responde por id: cada tentativa tem a sua resposta. */
let answers: Map<string, Partial<PaymentResponse> | Error>
beforeEach(async () => {
  answers = new Map()
  await clearPaymentJobs(payload)
  // Um teste daqui compra: o estoque volta, para os outros.
  await payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  })
})

const REFUNDED = { status: 'refunded', status_detail: 'refunded' }
const DISPUTED = { status: 'charged_back', status_detail: 'in_process' }
/** Nunca cobraram: ao lado de um devolvido, não seguram a cliente. */
const REFUSED = { status: 'rejected', status_detail: 'cc_rejected_other_reason' }
const CANCELLED = { status: 'cancelled', status_detail: 'by_collector' }
const PARTIAL = { ...APPROVED, status_detail: 'partially_refunded', partially_refunded: true }

const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
const setAttempt = (id: number, data: Partial<Transaction>) =>
  payload.update({ collection: 'transactions', id, data: data as never })

/** Uma tentativa com o QR mostrado, no estado dado, e o que o MP responde dela agora. */
async function attempt(status: Transaction['status'], mp: Partial<PaymentResponse> | Error) {
  const { cart, old, paymentId } = await recentPix(PIX_PENDING)
  const base = (await getPaid(paymentId)) as PaymentResponse
  const answer = (change: Partial<PaymentResponse> | Error) =>
    answers.set(paymentId, change instanceof Error ? change : { ...base, ...change })
  answer(mp)
  getPaid = async (id) => {
    const found = answers.get(id)
    if (!found) throw new Error(`leitura inesperada: ${id}`)
    if (found instanceof Error) throw found
    return found
  }
  if (status !== 'pending') await setAttempt(old.id, { status })
  return { cart, old, paymentId, answer, base }
}

/** Outra tentativa do mesmo carrinho, com o id do MP próprio. */
const sibling = (
  { customer, amount, currency, cart, items, paymentMethod }: Transaction,
  status: Transaction['status'],
  paymentIssue?: Transaction['paymentIssue'],
) =>
  payload.create({
    collection: 'transactions',
    data: {
      customer,
      amount,
      currency,
      cart,
      paymentMethod,
      status,
      paymentIssue,
      items: items?.map(({ id: _id, ...item }) => item),
      mercadopago: {
        reference: crypto.randomUUID(),
        paymentId: `${Date.now()}88`,
        paymentMethodId: 'pix',
      },
    } as never,
  })

/** Aprovada depois de encerrada: liquidada como o aviso do MP faria, já com a marca. */
async function held(
  status: Transaction['status'] = 'expired',
  change: Partial<PaymentResponse> = {},
) {
  const a = await attempt(status, { ...APPROVED, ...change })
  await settlePayment(
    await createLocalReq({}, payload),
    answers.get(a.paymentId) as PaymentResponse,
  )
  await clearPaymentJobs(payload)
  events = []
  return a
}

/** Um pedido da loja, de outra compra: o que o dono põe no campo "Pedido" da tentativa. */
async function paidOrder(): Promise<number> {
  const paid = await attempt('pending', APPROVED)
  await settlePayment(
    await createLocalReq({}, payload),
    answers.get(paid.paymentId) as PaymentResponse,
  )
  return (await reload(paid.old.id)).order as number
}

describe('tentativa marcada: nada novo é cobrado no carrinho', () => {
  test.each([
    ['expired', 'cartão', CARD, {}, 'aprovado sem pedido'],
    ['cancelled', 'Pix', PIX, {}, 'aprovado sem pedido'],
    ['refunded', 'cartão', CARD, {}, 'aprovado sem pedido'],
    ['expired', 'cartão', CARD, { transaction_amount: 1 }, 'valor diferente'],
    ['expired', 'Pix', PIX, PARTIAL, 'aprovado sem pedido'],
  ] as const)('%s, e um pagamento novo por %s → 503', async (status, _way, data, change, mark) => {
    const { cart, old } = await held(status, change)
    expect((await reload(old.id)).paymentIssue).toBe(mark)
    const { result, txs } = await initiateOn(cart, data)
    expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('outro Pix aberto no carrinho não é cancelado', async () => {
    const { cart, old, base } = await held()
    const other = await sibling(old, 'pending')
    answers.set(other.mercadopago!.paymentId!, {
      ...base,
      id: other.mercadopago!.paymentId!,
      external_reference: other.mercadopago!.reference!,
    })
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(events.filter((e) => e.startsWith('cancel'))).toEqual([])
    expect((await reload(other.id)).status).toBe('pending')
  })

  test.each([
    ['ainda aprovada', APPROVED],
    ['reembolsada em parte', PARTIAL],
    ['reembolsada, com a marca de parcial', { ...REFUNDED, partially_refunded: true }],
    [
      'contestada, numa situação que a loja não conhece',
      { status: 'charged_back', status_detail: 'nova' },
    ],
    ['em análise', { status: 'in_process', status_detail: 'in_review' }],
    ['reembolsada, mas de outra tentativa', { ...REFUNDED, external_reference: 'outra' }],
    ['leitura que falhou', new Error('fetch failed')],
  ])('lida agora %s → segue sem cobrar', async (_name, mp) => {
    const { cart, answer } = await held()
    answer(mp)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  test('marcada entre a conferência e a criação da tentativa → 503, com o carrinho travado', async () => {
    // O Pix aberto é cancelado antes do pagamento novo: nesse meio, o aviso do MP marca a outra.
    const { cart, answer, old } = await attempt('pending', PIX_PENDING)
    answer(PIX_PENDING)
    const cancel = cancelPaid
    cancelPaid = async (id) => {
      const done = await cancel(id)
      await sibling(old, 'expired', 'aprovado sem pedido')
      return done
    }
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })
})

// Do JSON do Mercado Pago até o painel e a tela: parte do valor voltou, e o resto segue com a loja, sem
// pedido. Todas as formas em que ele pode dizer isso (tests/int/mercadopago-order-mapping.int.spec.ts).
describe('parte do valor devolvida: o dinheiro segue sem pedido', () => {
  /** A situação de uma order, como a loja a lê. */
  const asRead = (status: string, orderDetail: string, paymentDetail: string) => {
    const { status_detail, partially_refunded, ...read } = fromOrder({
      status,
      status_detail: orderDetail,
      transactions: { payments: [{ status_detail: paymentDetail }] },
    })
    return { status: read.status, status_detail, partially_refunded }
  }
  const PARTS = [
    ['processed', 'partially_refunded', 'partially_refunded'],
    ['processed', 'refunded', 'refunded'],
    ['refunded', 'partially_refunded', 'refunded'],
    ['refunded', 'refunded', 'partially_refunded'],
  ] as const
  const WHOLE = asRead('refunded', 'refunded', 'refunded')
  const applied = async (paymentId: string) =>
    settlePayment(await createLocalReq({}, payload), answers.get(paymentId) as PaymentResponse)
  /** O alerta do painel some, e o QR de outro Pix volta, só com o dinheiro fora da loja. */
  const stillHeld = async (cart: Cart, id: number) => {
    const tx = await reload(id)
    expect(tx.paymentIssue).toBe('aprovado sem pedido')
    expect(isReleasedMoney(tx)).toBe(false)
    expect(await moneyOnHold(payload, cart.id, 0)).toBe(true)
  }

  test.each(PARTS)(
    'já marcada, e o aviso traz %s/%s (pagamento %s) → o alerta fica, e nenhum outro Pix nem cartão; o valor inteiro depois → livre',
    async (...parts) => {
      const { cart, old, paymentId, answer } = await held()
      answer(asRead(...parts))
      await applied(paymentId)
      await stillHeld(cart, old.id)
      for (const way of [PIX, CARD])
        expect((await initiateOn(cart, way)).result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)

      answer(WHOLE)
      await applied(paymentId)
      expect(isReleasedMoney(await reload(old.id))).toBe(true)
      expect(await moneyOnHold(payload, cart.id, 0)).toBe(false)
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    },
  )

  test.each(PARTS)(
    'ainda aberta, e a 1ª leitura já traz %s/%s (pagamento %s) → sem pedido, marcada, o dono avisado, nada novo cobrado',
    async (...parts) => {
      const { cart, old, paymentId } = await attempt('pending', asRead(...parts))
      expect(await applied(paymentId)).toBe('ignored')
      await stillHeld(cart, old.id)
      expect(await reload(old.id)).toMatchObject({ status: 'pending', order: null })
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'estorno-sem-pedido', transaction: old.id, payment: paymentId },
      ])
      expect((await initiateOn(cart, PIX)).result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)
    },
  )

  test.each(PARTS)(
    'paga com pedido, e depois %s/%s (pagamento %s) → o pedido diz "estorno parcial"; o valor inteiro depois → "estornado"',
    async (...parts) => {
      const { old, paymentId, answer } = await attempt('pending', APPROVED)
      await applied(paymentId)
      const order = (await reload(old.id)).order as number
      const issue = async () =>
        (await payload.findByID({ collection: 'orders', id: order, depth: 0 })).paymentIssue
      answer(asRead(...parts))
      await applied(paymentId)
      expect(await issue()).toBe('estorno parcial')
      answer(WHOLE)
      await applied(paymentId)
      expect(await issue()).toBe('estornado')
    },
  )
})

// A cliente contestou no cartão o pagamento marcado: o dinheiro está em disputa, e ela volta a poder
// comprar. Se a loja ganha e o pagamento volta a aprovado, é dinheiro sem pedido outra vez.
describe('marcada e contestada', () => {
  const disputed = (status_detail?: string) => ({ status: 'charged_back', status_detail })
  const alert = (tx: Transaction, kind: string) => ({
    kind,
    transaction: tx.id,
    payment: tx.mercadopago!.paymentId!,
  })

  test.each([
    ['em andamento', 'in_process', 'in_process'],
    ['liquidada', 'settled', 'settled'],
    ['devolvida', 'reimbursed', 'reimbursed'],
    ['sem o detalhe', undefined, 'in_process'],
  ])('%s → cobra de novo, e o dono é avisado da contestação', async (_name, detail, stored) => {
    const { cart, old, answer } = await held()
    answer(disputed(detail))
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    const after = await reload(old.id)
    expect(after).toMatchObject({
      paymentIssue: 'aprovado sem pedido',
      mercadopago: { statusDetail: stored },
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(after, 'estorno-sem-pedido')])
  })

  test('o aviso ao dono não entra na fila → 503, sem gravar a contestação; no "Pagar" seguinte, os dois', async () => {
    const { cart, old, answer } = await held()
    answer(disputed('in_process'))
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(new Error('banco fora'))
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('accredited')
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    const after = await reload(old.id)
    expect(after.mercadopago?.statusDetail).toBe('in_process')
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(after, 'estorno-sem-pedido')])
  })

  test('a leitura seguinte, sem o detalhe, não apaga o andamento nem avisa de novo', async () => {
    const { cart, old, answer } = await held()
    await setAttempt(old.id, {
      mercadopago: { ...(await reload(old.id)).mercadopago, statusDetail: 'settled' },
    })
    answer(disputed())
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('settled')
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('a loja ganha e o MP volta a aprovar → barra de novo, com o aviso de dinheiro sem pedido, uma vez só', async () => {
    const { cart, old, answer, base } = await held()
    answer(disputed('in_process'))
    const second = await initiateOn(cart, PIX)
    expect(second.result).toMatchObject({ status: 'pending' })
    const open = second.txs.find((tx) => tx.status === 'pending')!.mercadopago!
    answers.set(open.paymentId!, {
      ...base,
      id: open.paymentId!,
      external_reference: open.reference!,
    })
    await clearPaymentJobs(payload)
    answer(APPROVED)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(2)
    const after = await reload(old.id)
    expect(after.mercadopago?.statusDetail).toBe('accredited')
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(after, 'aprovado-sem-pedido')])
  })

  test('o aviso do MP chega aprovado entre a conferência e a criação da cobrança → 503, com o carrinho travado', async () => {
    const { cart, old, answer, base, paymentId } = await held()
    answer(disputed('in_process'))
    const second = await initiateOn(cart, PIX)
    const open = second.txs.find((tx) => tx.status === 'pending')!.mercadopago!
    answers.set(open.paymentId!, {
      ...base,
      id: open.paymentId!,
      external_reference: open.reference!,
    })
    const cancel = cancelPaid
    cancelPaid = async (id) => {
      const done = await cancel(id)
      await settlePayment(await createLocalReq({}, payload), {
        ...base,
        ...APPROVED,
        id: paymentId,
      } as PaymentResponse)
      return done
    }
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(2)
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('accredited')
  })

  test('valor diferente ainda pendente → fecha, cobra de novo e avisa uma vez só', async () => {
    const { cart, old, answer } = await held('pending', { transaction_amount: 1 })
    answer(disputed('in_process'))
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    const after = await reload(old.id)
    expect(after.status).toBe('refunded')
    expect(await queuedOwnerAlerts(payload)).toEqual([alert(after, 'estorno-sem-pedido')])
  })
})

describe('fim do bloqueio', () => {
  test('o MP confirma o reembolso inteiro → cobra de novo; a marca fica, e o dono não é avisado do reembolso que fez', async () => {
    const { cart, old, answer } = await held()
    answer(REFUNDED)
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(calls).toHaveLength(2)
    expect(await reload(old.id)).toMatchObject({
      status: 'expired',
      paymentIssue: 'aprovado sem pedido',
      mercadopago: { statusDetail: 'refunded' },
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('reembolsada e aprovada de novo → volta a barrar (vale a leitura de agora)', async () => {
    const { cart, old, paymentId, answer, base } = await held()
    answer(REFUNDED)
    const second = await initiateOn(cart, PIX)
    expect(second.result).toMatchObject({ status: 'pending' })
    const open = second.txs.find((tx) => tx.status === 'pending')!.mercadopago!
    answers.set(open.paymentId!, {
      ...base,
      id: open.paymentId!,
      external_reference: open.reference!,
    })
    answer(APPROVED)
    await clearPaymentJobs(payload)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(2)
    // O dinheiro voltou a ficar sem pedido: o dono é avisado de novo, uma vez só.
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: old.id, payment: paymentId },
    ])
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('accredited')
  })

  test('reembolsada com outro detalhe do MP → cobra, e grava "refunded" (é ele que a tela e o painel leem)', async () => {
    const { cart, old, answer } = await held()
    answer({ status: 'refunded', status_detail: 'accredited' })
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('refunded')
  })

  test('outra leitura gravou uma contestação no meio → não a apaga nem libera (503)', async () => {
    const { cart, old, answer } = await held()
    answer(REFUNDED)
    const read = getPaid
    getPaid = async (id) => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        data: { mercadopago: { statusDetail: 'in_process' } },
      })
      return read(id)
    }
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('in_process')
  })

  test('o banco falha ao gravar o reembolso lido → 503 "conferindo", nunca "tente de novo"; no log, o id da tentativa', async () => {
    const { cart, old, answer } = await held()
    answer(REFUNDED)
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions') throw new Error('banco fora')
      return updateOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const { result } = await initiateOn(cart, CARD)
    const logged = error.mock.calls.map(([entry]) => entry)
    vi.restoreAllMocks()
    expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(logged).toContainEqual(expect.objectContaining({ transactionID: old.id }))
    expect(calls).toHaveLength(1)
  })

  test('o dono preencheu o pedido da tentativa no painel → cobra de novo, sem ler o MP', async () => {
    const order = await paidOrder()
    const { cart, old, paymentId } = await held()
    await setAttempt(old.id, { order })
    events = []
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(events).not.toContain(`get:${paymentId}`)
  })

  // "Valor diferente" não encerra a tentativa: ela segue pendente, e o pedido preenchido libera igual.
  test.each([
    ['Pix', 'pix'],
    ['cartão', 'master'],
  ])(
    'valor diferente ainda pendente (%s), com o pedido preenchido → cobra de novo, sem ler nem cancelar',
    async (_way, paymentMethodId) => {
      const order = await paidOrder()
      const { cart, old, paymentId } = await held('pending', { transaction_amount: 1 })
      const marked = await reload(old.id)
      expect(marked).toMatchObject({ status: 'pending', paymentIssue: 'valor diferente' })
      await setAttempt(old.id, {
        order,
        mercadopago: { ...marked.mercadopago, paymentMethodId },
      })
      events = []
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
      expect(events).not.toContain(`get:${paymentId}`)
      expect(events).not.toContain(`cancel:${paymentId}`)
    },
  )

  test('valor diferente ainda pendente, sem o pedido, reembolsada inteira → fecha como estornada e cobra', async () => {
    const { cart, old, answer } = await held('pending', { transaction_amount: 1 })
    answer(REFUNDED)
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect((await reload(old.id)).status).toBe('refunded')
  })

  test('pendente em "análise longa" com o pedido preenchido, estornada → fecha, e a cliente compra de novo', async () => {
    const order = await paidOrder()
    const { cart, old, paymentId } = await attempt('pending', REFUNDED)
    await setAttempt(old.id, { order, paymentIssue: 'análise longa' })
    await settlePayment(
      await createLocalReq({}, payload),
      answers.get(paymentId) as PaymentResponse,
    )
    expect((await reload(old.id)).status).toBe('refunded')
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('"análise longa" não é marca de dinheiro: não barra', async () => {
    const { cart, old } = await attempt('cancelled', { status: 'cancelled', status_detail: 'x' })
    await setAttempt(old.id, { paymentIssue: 'análise longa' })
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
  })
})

describe('2 avisos do MP ao mesmo tempo → 1 aviso só ao dono', () => {
  test.each([
    ['encerrada, aprovada já com estorno parcial', false, 'estorno-sem-pedido', PARTIAL],
    ['já marcada e reembolsada, aprovada de novo', true, 'aprovado-sem-pedido', APPROVED],
  ] as const)('%s', async (_name, returned, kind, mp) => {
    const { old, paymentId, base } = returned ? await held() : await attempt('expired', PARTIAL)
    const settle = async (change: Partial<PaymentResponse>) =>
      settlePayment(await createLocalReq({}, payload), { ...base, ...change })
    if (returned) await settle(REFUNDED)
    await clearPaymentJobs(payload)
    // As 2 leituras antes da 1ª gravação: a 1ª espera a 2ª chegar nela.
    const updateOne = payload.db.updateOne.bind(payload.db)
    let both = () => {}
    const arrived = new Promise<void>((resolve) => (both = resolve))
    let writes = 0
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions') {
        if (++writes === 2) both()
        await arrived
      }
      return updateOne(args)
    })
    await Promise.all([settle(mp), settle(mp)])
    expect(writes).toBeGreaterThanOrEqual(2)
    expect((await reload(old.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind, transaction: old.id, payment: paymentId },
    ])
  })
})

describe('pendente aprovada já com estorno parcial', () => {
  test.each([
    ['Pix', 'pix'],
    ['cartão', 'master'],
  ])('%s → a marca e 503; com o pedido preenchido pelo dono, cobra', async (_way, method) => {
    const order = await paidOrder()
    const { cart, old } = await attempt('pending', { ...PARTIAL, payment_method_id: method })
    await setAttempt(old.id, {
      mercadopago: { ...(await reload(old.id)).mercadopago, paymentMethodId: method },
    })
    await age(old.id, 3)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(await reload(old.id)).toMatchObject({
      status: 'pending',
      paymentIssue: 'aprovado sem pedido',
    })
    await setAttempt(old.id, { order })
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
  })
})

// O dono preencheu o "Pedido" com o pagamento ainda em análise, e o MP o aprovou depois: a compra é
// daquele pedido. Nada novo é cobrado, e o dono sabe.
describe('aprovada com o pedido que o dono já tinha preenchido', () => {
  test.each([
    ['cartão', 'master', null],
    ['cartão', 'master', 'análise longa'],
    ['Pix', 'pix', null],
    ['Pix', 'pix', 'análise longa'],
  ] as const)(
    '%s (%s), marca %s → paga, com aquele pedido; o carrinho fica comprado, um aviso ao dono, e nada novo é cobrado',
    async (_way, paymentMethodId, paymentIssue) => {
      const order = await paidOrder()
      const { cart, old, paymentId } = await attempt('pending', APPROVED)
      await setAttempt(old.id, {
        order,
        paymentIssue,
        mercadopago: { ...(await reload(old.id)).mercadopago, paymentMethodId },
      })
      const orders = async () => (await payload.count({ collection: 'orders' })).totalDocs
      const before = await orders()
      await clearPaymentJobs(payload)
      const settle = async () =>
        settlePayment(await createLocalReq({}, payload), answers.get(paymentId) as PaymentResponse)
      expect(await settle()).toBe('order-created')
      expect(await settle()).toBe('already-settled')
      const after = await reload(old.id)
      expect(after).toMatchObject({ status: 'succeeded', mercadopago: { paymentId } })
      expect(after.order).toBe(order)
      expect(await orders()).toBe(before)
      expect(
        (await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })).purchasedAt,
      ).toBeTruthy()
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'aprovado-com-pedido', order, transaction: old.id, payment: paymentId },
      ])
      const charged = calls.length
      expect((await initiateOn(cart, CARD)).result).toMatchObject({
        status: 409,
        message: PURCHASED,
      })
      expect(calls).toHaveLength(charged)
    },
  )

  test('o aviso do MP se perdeu: o "Pagar" acha a aprovação, responde "já comprado" e não cobra', async () => {
    const order = await paidOrder()
    const { cart, old } = await attempt('pending', APPROVED)
    await setAttempt(old.id, { order })
    const charged = calls.length
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 409, message: PURCHASED })
    expect(calls).toHaveLength(charged)
    expect((await reload(old.id)).status).toBe('succeeded')
  })

  test('2 leituras ao mesmo tempo → um aviso só', async () => {
    const order = await paidOrder()
    const { old, paymentId } = await attempt('pending', APPROVED)
    await setAttempt(old.id, { order })
    await clearPaymentJobs(payload)
    const settle = async () =>
      settlePayment(await createLocalReq({}, payload), answers.get(paymentId) as PaymentResponse)
    const results = await Promise.all([settle(), settle()])
    expect(results.toSorted()).toEqual(['already-settled', 'order-created'])
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })
})

describe('marcada "valor diferente" sem o id gravado (achada pela referência)', () => {
  /** Sem resposta do MP na criação, há 3 min, já marcada. */
  async function withoutId(status: Transaction['status'] = 'pending') {
    const first = await initiate(PIX)
    const old = first.txs[0]!
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: old.id } },
      data: { status, paymentIssue: 'valor diferente', mercadopago: { paymentId: null } },
    })
    await age(old.id, 3)
    const found = (id: string, change: Partial<PaymentResponse>): PaymentResponse =>
      ({
        id,
        transaction_amount: 1,
        currency_id: 'BRL',
        external_reference: old.mercadopago!.reference!,
        payment_method_id: 'pix',
        ...change,
      }) as PaymentResponse
    return { cart: first.cart, old, found }
  }

  test.each([
    ['pending', 'todos reembolsados → cobra', [REFUNDED, REFUNDED], true],
    ['pending', 'um ainda aprovado → 503', [REFUNDED, APPROVED], false],
    ['pending', 'um contestado, outro reembolsado → 503', [DISPUTED, REFUNDED], false],
    ['pending', 'os dois contestados → 503', [DISPUTED, DISPUTED], false],
    ['pending', 'um só, contestado → cobra', [DISPUTED], true],
    ['pending', 'busca vazia → 503', [], false],
    // Encerrada, só a marca barra: a conferência das abertas não a olha.
    ['failed', 'todos reembolsados → cobra', [REFUNDED, REFUNDED], true],
    ['failed', 'um ainda aprovado → 503', [REFUNDED, APPROVED], false],
    ['failed', 'um contestado, outro reembolsado → 503', [DISPUTED, REFUNDED], false],
    ['failed', 'um só, contestado → cobra', [DISPUTED], true],
    [
      'pending',
      'dois reembolsados, um sem o detalhe → 503',
      [REFUNDED, { status: 'refunded' }],
      false,
    ],
    ['failed', 'busca vazia → 503', [], false],
  ] as const)('%s, %s', async (status, _name, states, charges) => {
    const { cart, found } = await withoutId(status)
    const list = states.map((s, i) => found(`${Date.now()}${i}`, s))
    search = async () => list
    getPaid = async (id) => list.find((p) => p.id === id)!
    const { result } = await initiateOn(cart, CARD)
    if (charges) expect(result).toMatchObject({ status: 'approved' })
    else expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(charges ? 2 : 1)
  })

  // O recusado e o cancelado nunca cobraram: não contam, e o outro precisa ter voltado inteiro.
  describe('com um recusado ou cancelado na mesma referência', () => {
    /** O que a tela (`/checkout/anterior`) e o "Pagar" respondem, nesta ordem. */
    async function answersTo(
      states: readonly Partial<PaymentResponse>[],
      status?: Transaction['status'],
    ) {
      const { cart, old, found } = await withoutId(status)
      const list = states.map((s, i) => found(`${Date.now()}${i}`, s))
      search = async () => list
      getPaid = async (id) => list.find((p) => p.id === id)!
      await clearPaymentJobs(payload)
      const req = await createLocalReq({}, payload)
      const attempts = await previousAttemptsOf(req, cart.id)
      const screen = await checkPreviousAttempts(req, fakeGateway(), attempts)
      const seen = await reload(old.id)
      const { result } = await initiateOn(cart, CARD)
      return { screen, seen, result }
    }

    test.each([
      ['recusado, pendente', REFUSED, 'pending'],
      ['cancelado, pendente', CANCELLED, 'pending'],
      ['recusado, encerrada', REFUSED, 'failed'],
    ] as const)('%s, e o outro reembolsado inteiro → cobra', async (_name, unpaid, status) => {
      const { screen, seen, result } = await answersTo([unpaid, REFUNDED], status)
      expect(screen).toBe('livre')
      // O detalhe gravado é o do reembolso, nunca o do recusado: é ele que a tela e o painel leem.
      expect(seen).toMatchObject({
        status: status === 'pending' ? 'refunded' : status,
        mercadopago: { statusDetail: 'refunded' },
      })
      expect(result).toMatchObject({ status: 'approved' })
      expect(await queuedOwnerAlerts(payload)).toEqual([])
    })

    test.each([
      ['ausente (só o recusado)', []],
      ['cancelado, nenhum reembolsado', [CANCELLED]],
      ['aprovado', [APPROVED]],
      ['reembolsado em parte', [PARTIAL]],
      [
        'dado como reembolsado, com a marca de parcial',
        [{ ...REFUNDED, partially_refunded: true }],
      ],
      ['contestado, em andamento', [DISPUTED]],
      ['contestado, liquidado', [{ ...DISPUTED, status_detail: 'settled' }]],
      ['contestado, devolvido', [{ ...DISPUTED, status_detail: 'reimbursed' }]],
      ['reembolsado, sem o detalhe', [{ status: 'refunded' }]],
      ['reembolsado, com outro detalhe', [{ ...REFUNDED, status_detail: 'accredited' }]],
      ['reembolsado, sem a referência', [{ ...REFUNDED, external_reference: undefined }]],
      ['sem a situação', [{ status_detail: 'refunded' }]],
      ['numa situação desconhecida', [{ status: 'nova', status_detail: 'refunded' }]],
      ['ainda pendente', [PIX_PENDING]],
      ['em análise', [{ status: 'in_process', status_detail: 'in_review' }]],
      ['reembolsado inteiro, e um terceiro contestado', [REFUNDED, DISPUTED]],
      ['reembolsado inteiro, e um terceiro aprovado', [REFUNDED, APPROVED]],
    ] as const)('o outro %s → 503', async (_name, others) => {
      const logged = vi.spyOn(payload.logger, 'error')
      const { screen, result } = await answersTo([REFUSED, ...others])
      expect(screen).toBe('conferindo')
      expect(result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)
      // Barra pela regra, não por uma falha no caminho.
      expect(logged.mock.calls.map(([entry]) => (entry as { msg?: string }).msg)).not.toContain(
        'Dinheiro sem pedido: falha ao gravar a leitura do Mercado Pago',
      )
    })
  })

  // O alerta do painel e o bloqueio do QR só saem quando todos os pagamentos daquela compra estão resolvidos.
  describe('2 pagamentos de valor diferente', () => {
    async function two(a: Partial<PaymentResponse>, b: Partial<PaymentResponse>) {
      const { cart, old, found } = await withoutId()
      await setAttempt(old.id, { paymentIssue: null })
      const list = [found(`${Date.now()}1`, a), found(`${Date.now()}2`, b)]
      search = async () => list
      getPaid = async (id) => list.find((p) => p.id === id)!
      await clearPaymentJobs(payload)
      const req = () => createLocalReq({}, payload)
      return {
        cart,
        old,
        list,
        /** O aviso do MP de um deles, como o webhook o aplica. */
        notify: async (p: PaymentResponse) => {
          await settlePayment(await req(), p)
          await confirmHeldRefund(await req(), fakeGateway(), p)
        },
        check: async () =>
          settleByReference(await req(), fakeGateway(), await reload(old.id), {
            now: Date.now(),
            via: 'conferência periódica',
          }),
        held: async () => ({
          alert: !isReleasedMoney(await reload(old.id)),
          onHold: await moneyOnHold(payload, cart.id, 0),
        }),
      }
    }
    const HELD = { alert: true, onHold: true }
    const FREE = { alert: false, onHold: false }

    test.each(['pelo aviso do MP', 'pela conferência periódica'] as const)(
      'um aprovado e o outro reembolsado, %s → segue barrando; os dois reembolsados → libera',
      async (way) => {
        const { cart, old, list, notify, check, held } = await two(APPROVED, REFUNDED)
        const read = async () => {
          if (way === 'pela conferência periódica') return check()
          for (const p of list) await notify(p)
        }
        await read()
        await read()
        expect(await held()).toEqual(HELD)
        expect(await reload(old.id)).toMatchObject({
          status: 'pending',
          paymentIssue: 'valor diferente',
        })
        expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
        Object.assign(list[0]!, REFUNDED)
        await read()
        expect(await held()).toEqual(FREE)
        expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
      },
    )

    test('um aprovado e o outro contestado → segue barrando, e o dono é avisado da contestação uma vez só', async () => {
      const { old, list, notify, check, held } = await two(APPROVED, DISPUTED)
      for (const p of list) await notify(p)
      await notify(list[1]!)
      await check()
      expect(await held()).toEqual(HELD)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'valor-diferente', transaction: old.id, payment: String(list[0]!.id) },
        { kind: 'estorno-sem-pedido', transaction: old.id, payment: String(list[1]!.id) },
      ])
    })

    test('a busca do MP falha ao conferir → segue barrando, sem perder o alerta', async () => {
      const { list, notify, held } = await two(APPROVED, REFUNDED)
      await notify(list[0]!)
      search = async () => {
        throw new Error('MP fora')
      }
      await expect(notify(list[1]!)).rejects.toThrow('MP fora')
      expect(await held()).toEqual(HELD)
    })

    test('o de valor certo vira o pedido: a marca do outro fica até ele ser reembolsado inteiro', async () => {
      const { old, list, notify } = await two(APPROVED, APPROVED)
      Object.assign(list[1]!, { transaction_amount: old.amount! / 100 })
      for (const p of list) await notify(p)
      expect(await reload(old.id)).toMatchObject({
        status: 'succeeded',
        paymentIssue: 'valor diferente',
        mercadopago: { paymentId: list[1]!.id },
      })
      Object.assign(list[0]!, PARTIAL)
      await notify(list[0]!)
      expect((await reload(old.id)).paymentIssue).toBe('valor diferente')
      // Contestado não é devolvido inteiro.
      Object.assign(list[0]!, { ...DISPUTED, partially_refunded: undefined })
      await notify(list[0]!)
      expect((await reload(old.id)).paymentIssue).toBe('valor diferente')
      Object.assign(list[0]!, REFUNDED)
      await notify(list[0]!)
      const after = await reload(old.id)
      expect(after.paymentIssue ?? null).toBeNull()
      expect(after).toMatchObject({ status: 'succeeded', mercadopago: { paymentId: list[1]!.id } })
    })
  })

  // A conferência periódica acha 2 pagamentos: o aprovado de outro valor marca a tentativa, e o que tem
  // o valor dela não pode ficar com ela: a loja deixaria de olhar o primeiro.
  describe('com outro pagamento, do valor certo, na mesma referência', () => {
    async function checked(right: Partial<PaymentResponse>) {
      const { cart, old, found } = await withoutId()
      await setAttempt(old.id, { paymentIssue: null })
      const wrong = found(`${Date.now()}1`, APPROVED)
      const other = found(`${Date.now()}2`, { ...right, transaction_amount: old.amount! / 100 })
      const list = [wrong, other]
      search = async () => list
      getPaid = async (id) => list.find((p) => p.id === id)!
      await clearPaymentJobs(payload)
      const check = async () =>
        settleByReference(await createLocalReq({}, payload), fakeGateway(), await reload(old.id), {
          now: Date.now(),
          via: 'conferência periódica',
        })
      await check()
      return { cart, old, wrong, other, check }
    }

    test.each([
      ['recusado', REFUSED],
      ['cancelado', CANCELLED],
      ['reembolsado inteiro', REFUNDED],
    ] as const)(
      '%s → barra enquanto o outro está aprovado; reembolsado inteiro, cobra',
      async (_name, right) => {
        const { cart, old, wrong } = await checked(right)
        const after = await reload(old.id)
        expect(after.paymentIssue).toBe('valor diferente')
        expect(after.mercadopago?.paymentId ?? null).toBeNull()
        expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
        expect(calls).toHaveLength(1)
        Object.assign(wrong, REFUNDED)
        expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
        expect((await reload(old.id)).mercadopago?.statusDetail).toBe('refunded')
      },
    )

    test.each([
      ['contestado', DISPUTED],
      ['estornado em parte', PARTIAL],
      ['ainda pendente', PIX_PENDING],
      ['em análise', { status: 'in_process', status_detail: 'in_review' }],
    ] as const)('%s → barra enquanto o outro está aprovado', async (_name, right) => {
      const { cart, old } = await checked(right)
      expect((await reload(old.id)).mercadopago?.paymentId ?? null).toBeNull()
      expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)
    })

    test.each([
      ['contestado', DISPUTED],
      ['reembolsado inteiro', REFUNDED],
      ['estornado em parte', PARTIAL],
    ] as const)(
      '%s → o alerta e o bloqueio do outro ficam, e o dono é avisado uma vez, não a cada conferência',
      async (_name, right) => {
        const { cart, old, wrong, check } = await checked(right)
        await check()
        await check()
        const after = await reload(old.id)
        expect(after).toMatchObject({
          status: 'pending',
          paymentIssue: 'valor diferente',
          mercadopago: { statusDetail: 'accredited' },
        })
        expect(await moneyOnHold(payload, cart.id, 0)).toBe(true)
        expect(await queuedOwnerAlerts(payload)).toEqual([
          { kind: 'valor-diferente', transaction: old.id, payment: String(wrong.id) },
        ])
      },
    )

    test('aprovado com a tentativa já encerrada: não vira pedido, e a loja segue lendo os dois', async () => {
      const { cart, old, wrong, other } = await checked(DISPUTED)
      await setAttempt(old.id, { status: 'refunded' })
      Object.assign(other, APPROVED)
      expect(await settlePayment(await createLocalReq({}, payload), other)).toBe('ignored')
      expect((await reload(old.id)).mercadopago?.paymentId ?? null).toBeNull()
      Object.assign(other, REFUNDED)
      expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
      Object.assign(wrong, REFUNDED)
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    })

    test('aprovado depois de o outro ser reembolsado inteiro → barra de novo também o QR, com um aviso, e sem ficar com a tentativa', async () => {
      const { cart, old, wrong, other } = await checked(REFUSED)
      const settle = async (p: PaymentResponse) => {
        const applied = await settlePayment(await createLocalReq({}, payload), p)
        await confirmHeldRefund(await createLocalReq({}, payload), fakeGateway(), p)
        return applied
      }
      Object.assign(wrong, REFUNDED)
      await settle(wrong)
      // O recusado lido de novo não é dinheiro: segue liberada.
      await settle(other)
      expect(await moneyOnHold(payload, cart.id, 0)).toBe(false)
      await clearPaymentJobs(payload)
      Object.assign(other, APPROVED)
      expect(await settle(other)).toBe('ignored')
      expect(await settle(other)).toBe('ignored')
      expect(await moneyOnHold(payload, cart.id, 0)).toBe(true)
      expect((await reload(old.id)).mercadopago?.paymentId ?? null).toBeNull()
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'valor-diferente', transaction: old.id, payment: String(other.id) },
      ])
      expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    })

    test('aprovado, com o outro contestado → vira o pedido; as conferências não repetem aviso, e nada novo é cobrado', async () => {
      const { cart, old, wrong, other, check } = await checked(REFUSED)
      Object.assign(wrong, DISPUTED)
      Object.assign(other, APPROVED)
      await settlePayment(await createLocalReq({}, payload), wrong)
      await clearPaymentJobs(payload)
      await check()
      await check()
      await check()
      expect(await queuedOwnerAlerts(payload)).toEqual([])
      // A marca fica: o contestado ainda não voltou inteiro.
      expect(await reload(old.id)).toMatchObject({
        status: 'succeeded',
        paymentIssue: 'valor diferente',
        mercadopago: { paymentId: other.id },
      })
      const charged = calls.length
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 409 })
      expect(calls).toHaveLength(charged)
    })

    test.each([
      ['recusado', REFUSED],
      ['reembolsado inteiro', REFUNDED],
    ] as const)(
      '%s, com a tentativa marcada fechada por uma busca vazia → não fica com ela',
      async (_name, right) => {
        const { old, other } = await checked(right)
        await closeNotFound(await createLocalReq({}, payload), old.id, 'conferência periódica')
        expect((await reload(old.id)).mercadopago?.statusDetail).toBe('nao_encontrado_no_mp')
        expect(await settlePayment(await createLocalReq({}, payload), other)).toBe('ignored')
        expect((await reload(old.id)).mercadopago?.paymentId ?? null).toBeNull()
      },
    )

    test.each([
      ['recusado', REFUSED],
      ['reembolsado inteiro', REFUNDED],
    ] as const)(
      'o aviso do %s chega junto do que marca a tentativa → não fica com ela',
      async (_name, right) => {
        const { old, found } = await withoutId()
        await setAttempt(old.id, { paymentIssue: null })
        const find = payload.find.bind(payload)
        let marked = false
        vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
          const read = await find(args)
          // Lida ainda sem a marca; o outro aviso a grava antes da gravação deste.
          if (!marked && JSON.stringify(args.where ?? {}).includes('mercadopago.reference')) {
            marked = true
            await payload.db.updateOne({
              collection: 'transactions',
              where: { id: { equals: old.id } },
              data: { paymentIssue: 'valor diferente' },
            })
          }
          return read
        }) as typeof payload.find)
        const paid = found(`${Date.now()}9`, { ...right, transaction_amount: old.amount! / 100 })
        expect(await settlePayment(await createLocalReq({}, payload), paid)).toBe('ignored')
        expect(marked).toBe(true)
        expect((await reload(old.id)).mercadopago?.paymentId ?? null).toBeNull()
      },
    )

    test('contestado, com o pedido que o dono já preencheu → o pedido ganha a marca', async () => {
      const order = await paidOrder()
      const { old, found } = await withoutId()
      await setAttempt(old.id, { order })
      const other = found(`${Date.now()}7`, { ...DISPUTED, transaction_amount: old.amount! / 100 })
      await settlePayment(await createLocalReq({}, payload), other)
      const { paymentIssue } = await payload.findByID({
        collection: 'orders',
        id: order,
        depth: 0,
      })
      expect(paymentIssue).toBe('contestado')
    })

    test('aprovado → vira o pedido, com o id dele', async () => {
      const { cart, old, other } = await checked(APPROVED)
      const after = await reload(old.id)
      expect(after).toMatchObject({ status: 'succeeded', mercadopago: { paymentId: other.id } })
      expect(after.order).toEqual(expect.any(Number))
      expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 409 })
      expect(calls).toHaveLength(1)
    })
  })

  test('contestada, vista só pela tela (`/checkout/anterior`), e aprovada de novo → fecha na hora, e o dono recebe os 2 avisos', async () => {
    const { cart, old, found } = await withoutId()
    const paid = found(`${Date.now()}55`, APPROVED)
    const disputed = { ...paid, ...DISPUTED }
    search = async () => [disputed]
    getPaid = async () => disputed
    await clearPaymentJobs(payload)
    const req = await createLocalReq({}, payload)
    const attempts = await previousAttemptsOf(req, cart.id)
    expect(await checkPreviousAttempts(req, fakeGateway(), attempts)).toBe('livre')
    expect((await reload(old.id)).status).toBe('refunded')
    await settlePayment(await createLocalReq({}, payload), paid)
    await settlePayment(await createLocalReq({}, payload), paid)
    const alert = { transaction: old.id, payment: String(paid.id) }
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estorno-sem-pedido', ...alert },
      { kind: 'valor-diferente', ...alert },
    ])
  })

  test('ainda pendente, com o pedido preenchido → cobra, sem buscar no MP', async () => {
    const order = await paidOrder()
    const { cart, old, found } = await withoutId()
    await setAttempt(old.id, { order })
    const approved = found(`${Date.now()}66`, APPROVED)
    let searches = 0
    search = async () => {
      searches++
      return [approved]
    }
    getPaid = async () => approved
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(searches).toBe(0)
  })

  test('sem marca, achada pela busca já aprovada com estorno parcial → 503 `conferindo_anterior`', async () => {
    const { cart, old, found } = await withoutId()
    await setAttempt(old.id, { paymentIssue: null })
    const partial = found(`${Date.now()}77`, { ...PARTIAL, transaction_amount: old.amount! / 100 })
    search = async () => [partial]
    getPaid = async () => partial
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })
})

describe('tentativa vencida ou cancelada há pouco, ainda sem marca (o aviso do MP não chegou)', () => {
  test.each(['expired', 'cancelled'] as const)(
    '%s e aprovada no MP → a marca, o aviso ao dono e 503, nada cobrado',
    async (status) => {
      const { cart, old, paymentId } = await attempt(status, APPROVED)
      expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
      expect(calls).toHaveLength(1)
      expect((await reload(old.id)).paymentIssue).toBe('aprovado sem pedido')
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'aprovado-sem-pedido', transaction: old.id, payment: paymentId },
      ])
    },
  )

  test('aprovada no MP, e o banco falha ao reler a tentativa → a marca e 503, nada cobrado', async () => {
    const { cart, old } = await attempt('expired', APPROVED)
    const findByID = payload.findByID.bind(payload)
    let failed = false
    vi.spyOn(payload, 'findByID').mockImplementation(((args: Parameters<typeof findByID>[0]) => {
      if (args.collection === 'transactions' && !failed) {
        failed = true
        return Promise.reject(new Error('banco fora'))
      }
      return findByID(args)
    }) as typeof findByID)
    const { result } = await initiateOn(cart, CARD)
    vi.restoreAllMocks()
    expect(failed).toBe(true)
    expect(result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
    expect((await reload(old.id)).paymentIssue).toBe('aprovado sem pedido')
  })

  test('em análise no MP (pode virar paga) → não cobra (503)', async () => {
    const { cart } = await attempt('expired', { status: 'in_process', status_detail: 'in_review' })
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  test('numa situação do MP que a loja não conhece → não cobra (503)', async () => {
    const { cart } = await attempt('expired', { status: 'novo_status', status_detail: 'x' })
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  test('Pix sem código, fechado pela validade, que o MP ainda gera → cobra (ninguém o paga)', async () => {
    const { cart, old } = await attempt('pending', GENERATING)
    // Como a conferência periódica a fecha: o MP ainda gerava o código.
    await updatePending(
      await createLocalReq({}, payload),
      old.id,
      { status: 'expired', mercadopago: { statusDetail: 'expired' } },
      'in_process',
    )
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('Pix com o código já mostrado, fechado pela validade, que o MP lê processando sem o código → não cobra (503): pode ter sido pago no último instante', async () => {
    const { cart, old } = await attempt('pending', GENERATING)
    await updatePending(
      await createLocalReq({}, payload),
      old.id,
      { status: 'expired', mercadopago: { statusDetail: 'expired' } },
      'pending',
    )
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  // A contestação leva semanas: a estornada é lida em qualquer idade, não só nas 24 h.
  test('estornada há dias que o MP voltou a aprovar → a marca, o aviso e 503', async () => {
    const { cart, old, paymentId } = await attempt('refunded', APPROVED)
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`update transactions set updated_at = now() - interval '20 days' where id = ${old.id}`,
    )
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: old.id, payment: paymentId },
    ])
  })

  test('estornada que segue estornada → cobra, sem aviso', async () => {
    const { cart } = await attempt('refunded', REFUNDED)
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('muitas encerradas → todas lidas, no máximo 10 ao mesmo tempo', async () => {
    const { cart, old, base } = await attempt('expired', { status: 'cancelled' })
    const ids = [old.mercadopago!.paymentId!]
    for (let i = 0; i < 12; i++) {
      const { mercadopago } = await payload.create({
        collection: 'transactions',
        data: {
          customer: old.customer,
          amount: old.amount,
          currency: 'BRL',
          cart: cart.id,
          paymentMethod: 'mercadopago',
          status: 'cancelled',
          items: old.items?.map(({ id: _id, ...item }) => item),
          mercadopago: {
            reference: crypto.randomUUID(),
            paymentId: `${Date.now()}9${i}`,
            paymentMethodId: 'pix',
          },
        } as never,
      })
      ids.push(mercadopago!.paymentId!)
    }
    let now = 0
    let most = 0
    const read = new Set<string>()
    getPaid = async (id) => {
      read.add(id)
      most = Math.max(most, ++now)
      await new Promise((resolve) => setTimeout(resolve, 5))
      now--
      return { ...base, id, status: 'cancelled', status_detail: 'by_collector' }
    }
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(read.size).toBe(13)
    expect(most).toBe(10)
  })

  /** Um Pix cancelado agora há pouco, do mesmo carrinho. */
  const closed = ({ customer, amount, cart }: Transaction) =>
    payload.db.create({
      collection: 'transactions',
      data: {
        customer,
        amount,
        currency: 'BRL',
        cart,
        paymentMethod: 'mercadopago',
        status: 'cancelled',
        mercadopago: {
          reference: crypto.randomUUID(),
          paymentId: crypto.randomUUID(),
          paymentMethodId: 'pix',
        },
      },
    })

  /** Passa do limite de leituras (D-0090). */
  const closeTooMany = async (tx: Transaction) => {
    for (let i = 0; i < 31; i++) await closed(tx)
  }
  /** O que a rota do pagamento anterior responde à tela. */
  const askRoute = async (cartID: number) => {
    const req = await createLocalReq({}, payload)
    return checkPreviousAttempts(req, fakeGateway(), await previousAttemptsOf(req, cartID))
  }
  const BOUGHT = { error: true, status: 409, message: PURCHASED }

  // O limite de leituras por vez (D-0090).
  test('30 encerradas → todas lidas, e cobra; 31 → só a aberta é lida: 503 "conferindo", ou o pedido dela', async () => {
    const { cart, old, base } = await attempt('expired', { status: 'cancelled' })
    const close = () => closed(old)
    for (let i = 0; i < 29; i++) await close()
    getPaid = async (id) => ({ ...base, id, status: 'cancelled', status_detail: 'by_collector' })
    const reads = () => events.filter((e) => e.startsWith('get:')).length
    events = []
    expect(await askRoute(cart.id)).toBe('livre')
    expect(reads()).toBe(30)
    events = []
    const second = await initiateOn(cart, PIX)
    expect(second.result).toMatchObject({ status: 'pending' })
    expect(reads()).toBe(30)
    expect(calls).toHaveLength(2)
    await close()
    // O Pix novo, aberto: o único que se lê daqui em diante.
    const open = second.txs.find((tx) => tx.status === 'pending')!
    const { paymentId, reference } = open.mercadopago!
    let mp: Partial<PaymentResponse> = PIX_PENDING
    getPaid = async (id) => {
      expect(id).toBe(paymentId)
      return { ...base, id, external_reference: reference!, ...mp }
    }
    events = []
    expect(await askRoute(cart.id)).toBe('conferindo')
    const error = vi.spyOn(payload.logger, 'error')
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    // Nem cancelado: a cliente ainda pode pagá-lo.
    expect(events).toEqual([`get:${paymentId}`, `get:${paymentId}`])
    expect(calls).toHaveLength(2)
    expect(error).toHaveBeenCalledWith({
      msg: 'Tentativas encerradas demais no carrinho: não lidas, nada cobrado',
      cartID: cart.id,
      closed: 31,
    })
    // Pago, com o aviso do MP perdido: vira o pedido na hora.
    mp = APPROVED
    expect((await initiateOn(cart, CARD)).result).toEqual(BOUGHT)
    expect((await reload(open.id)).status).toBe('succeeded')
    expect(calls).toHaveLength(2)
  })

  test('31 encerradas: a aberta paga → a rota do pagamento anterior responde "comprado"', async () => {
    const { cart, old } = await attempt('pending', APPROVED)
    await closeTooMany(old)
    expect(await askRoute(cart.id)).toBe('comprado')
    expect((await reload(old.id)).status).toBe('succeeded')
  })

  test('31 encerradas e uma aberta sem o id do pagamento: o "Pagar" recusa sem a buscar, e a rota do pagamento anterior a acha paga', async () => {
    const { cart, old, base, paymentId } = await attempt('pending', APPROVED)
    await setAttempt(old.id, { mercadopago: { ...old.mercadopago, paymentId: null } })
    await age(old.id, 3)
    await closeTooMany(old)
    const searches: string[] = []
    search = async (reference) => {
      searches.push(reference)
      return [{ ...base, ...APPROVED, id: paymentId }]
    }
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(searches).toEqual([])
    expect(calls).toHaveLength(1)
    expect((await reload(old.id)).status).toBe('pending')
    expect(await askRoute(cart.id)).toBe('comprado')
    expect(searches).toEqual([old.mercadopago!.reference])
    expect((await reload(old.id)).status).toBe('succeeded')
  })

  test('31 encerradas e a leitura de uma aberta falhou: "conferindo", nada cobrado; a outra aberta, paga, vira o pedido', async () => {
    const { cart, old, base, paymentId } = await attempt('pending', new Error('fetch failed'))
    await closeTooMany(old)
    events = []
    expect(await askRoute(cart.id)).toBe('conferindo')
    expect(events).toEqual([`get:${paymentId}`])
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(events).toEqual([`get:${paymentId}`, `get:${paymentId}`])
    const { id, mercadopago } = await sibling(old, 'pending')
    answers.set(mercadopago!.paymentId!, {
      ...base,
      ...APPROVED,
      id: mercadopago!.paymentId!,
      external_reference: mercadopago!.reference!,
    })
    expect((await initiateOn(cart, CARD)).result).toEqual(BOUGHT)
    expect(calls).toHaveLength(1)
    expect((await reload(id)).status).toBe('succeeded')
    expect((await reload(old.id)).status).toBe('pending')
  })

  test('31 encerradas e o banco falha ao aplicar a aberta paga: "conferindo", nunca "tente de novo"; na vez seguinte, o pedido', async () => {
    const { cart, old } = await attempt('pending', APPROVED)
    await closeTooMany(old)
    const bankDown = () =>
      vi.spyOn(payload.db, 'beginTransaction').mockRejectedValueOnce(databaseError('57P01'))
    bankDown()
    expect(await askRoute(cart.id)).toBe('conferindo')
    bankDown()
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await reload(old.id)).status).toBe('pending')
    expect((await initiateOn(cart, CARD)).result).toEqual(BOUGHT)
    expect((await reload(old.id)).status).toBe('succeeded')
    expect(calls).toHaveLength(1)
  })

  test('31 encerradas e uma aberta paga: vira o pedido, e o outro Pix aberto é cancelado', async () => {
    const { cart, old, base } = await attempt('pending', APPROVED)
    const { id, mercadopago } = await sibling(old, 'pending')
    answers.set(mercadopago!.paymentId!, {
      ...base,
      id: mercadopago!.paymentId!,
      external_reference: mercadopago!.reference!,
    })
    await closeTooMany(old)
    expect((await initiateOn(cart, CARD)).result).toEqual(BOUGHT)
    expect(events.filter((e) => e.startsWith('cancel'))).toEqual([
      `cancel:${mercadopago!.paymentId}`,
    ])
    expect((await reload(id)).status).toBe('cancelled')
    expect(calls).toHaveLength(1)
  })

  test('31 encerradas e dinheiro sem pedido: o reembolso segue lido e gravado, e o limite ainda barra', async () => {
    const { cart, old, answer } = await held()
    await closeTooMany(old)
    answer(REFUNDED)
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await reload(old.id)).mercadopago?.statusDetail).toBe('refunded')
    expect(calls).toHaveLength(1)
  })

  test('com outra já marcada no carrinho → também ganha a marca e o aviso', async () => {
    const { cart, old, base } = await held()
    const late = await sibling(old, 'expired')
    answers.set(late.mercadopago!.paymentId!, {
      ...base,
      ...APPROVED,
      id: late.mercadopago!.paymentId!,
      external_reference: late.mercadopago!.reference!,
    })
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect((await reload(late.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('a leitura falhou → não cobra (503)', async () => {
    const { cart } = await attempt('expired', new Error('fetch failed'))
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  test.each([
    ['vencida que o MP ainda dá como pendente', 'expired', PIX_PENDING],
    ['cancelada', 'cancelled', { status: 'cancelled', status_detail: 'by_collector' }],
    ['reembolsada', 'cancelled', REFUNDED],
  ] as const)('%s → cobra, sem cancelar nada nem avisar o dono', async (_name, status, mp) => {
    const { cart, paymentId } = await attempt(status, mp)
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(events).toContain(`get:${paymentId}`)
    expect(events.filter((e) => e.startsWith('cancel'))).toEqual([])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('encerrada há quase 24 h e aprovada no MP → não cobra (503)', async () => {
    const { cart, old } = await attempt('expired', APPROVED)
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`update transactions set updated_at = now() - interval '23 hours' where id = ${old.id}`,
    )
    expect((await initiateOn(cart, CARD)).result).toEqual(REFUSED_UNCONFIRMED)
    expect(calls).toHaveLength(1)
  })

  test('encerrada há mais de 24 h → não é lida (a conferência periódica cuida dela)', async () => {
    const { cart, old, paymentId } = await attempt('expired', APPROVED)
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`update transactions set updated_at = now() - interval '25 hours' where id = ${old.id}`,
    )
    events = []
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(events).not.toContain(`get:${paymentId}`)
  })

  test('as leituras começam juntas: a da encerrada não espera a do Pix aberto', async () => {
    const { cart, paymentId, base } = await attempt('expired', {
      status: 'cancelled',
      status_detail: 'expired',
    })
    const open = (await initiateOn(cart, PIX)).txs.find((tx) => tx.status === 'pending')!
    const openId = open.mercadopago!.paymentId!
    const pending = { ...base, id: openId, external_reference: open.mercadopago!.reference! }
    const started: string[] = []
    let both = () => {}
    const together = new Promise<void>((resolve) => (both = resolve))
    getPaid = async (id) => {
      started.push(id)
      if (started.length === 2) both()
      await together
      return id === openId ? pending : (answers.get(paymentId) as Partial<PaymentResponse>)
    }
    expect((await initiateOn(cart, CARD)).result).toMatchObject({ status: 'approved' })
    expect(started.sort()).toEqual([paymentId, openId].sort())
  })
})
