// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
  type Payload,
  ValidationError,
} from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { DOUBLE_PAYMENT, STOCK_ISSUE } from '@/lib/orderIssue'
import { queueOwnerAlert } from '@/payments/jobs/ownerAlert'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { type SettleResult, settlePayment } from '@/payments/mercadopago/settle'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import {
  clearPaymentAlertMarks,
  clearPaymentJobs,
  queuedOwnerAlerts,
} from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/**
 * O aprovado vira pedido (`approve`, em settle.ts): o que acontece com o estoque, o carrinho e o
 * retrato da compra. Tudo ou nada: a baixa, o pedido e a tentativa paga ficam juntos, ou nada fica.
 * O aviso do Mercado Pago e a assinatura dele estão em `mercadopago-webhook`; aqui a liquidação é
 * chamada direto, com o pagamento como a loja o lê.
 */
let payload: Payload
const startedAt = new Date()
let photo: number
const context = { disableRevalidate: true }
const UNIT = 1000

let seq = 0
const nextId = () => `criacao-${startedAt.getTime()}-${++seq}`

const product = async (inventory: number, extra: Record<string, unknown> = {}) =>
  (
    await payload.create({
      collection: 'products',
      data: {
        title: 'Vela de agora',
        slug: `criacao-${Date.now()}-${Math.random()}`.replace('.', ''),
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: UNIT,
        _status: 'published',
        ...shippingData(),
        inventory,
        ...extra,
      },
      context,
    })
  ).id

/** Uma variação publicada, de R$ 9,90, com o produto dela. */
async function variant(inventory: number) {
  const stamp = `${Date.now()}-${Math.random()}`.replace('.', '')
  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `cor-${stamp}`, label: 'Cor' },
    context,
  })
  const option = await payload.create({
    collection: 'variantOptions',
    data: { variantType: type.id, label: 'Branca', value: `branca-${stamp}` },
    context,
  })
  const parent = await product(0, { enableVariants: true, variantTypes: [type.id] })
  const created = await payload.create({
    collection: 'variants',
    data: {
      product: parent,
      options: [option.id],
      inventory,
      priceInBRLEnabled: true,
      priceInBRL: 990,
      _status: 'published',
      ...shippingData(),
    },
    context,
  })
  return { product: parent, variant: created.id }
}

const customer = () =>
  payload.create({
    collection: 'users',
    data: {
      email: `criacao-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: 'senha-de-teste-longa',
      roles: ['customer'],
    },
  })

type Line = { product?: number; variant?: number; quantity: number; variantTitle?: string }

/**
 * A tentativa aberta como o `initiatePayment` a grava (o retrato de cada item) e o pagamento dela
 * aprovado no Mercado Pago. `cartItems`: o carrinho de agora, se for diferente do retrato; `null`,
 * sem carrinho.
 */
async function attempt(
  lines: Line[],
  opts: {
    customer?: number
    cartItems?: Line[] | null
    cart?: number
    amount?: number
    mp?: Record<string, unknown>
  } = {},
) {
  const paymentId = nextId()
  const amount = opts.amount ?? lines.reduce((sum, line) => sum + UNIT * line.quantity, 0)
  const cart =
    opts.cart ??
    (opts.cartItems === null
      ? undefined
      : (
          await payload.create({
            collection: 'carts',
            data: {
              ...(opts.customer ? { customer: opts.customer } : {}),
              items: (opts.cartItems ?? lines).map(({ product, variant, quantity }) => ({
                product,
                variant,
                quantity,
              })),
              currency: 'BRL',
            },
          })
        ).id)
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      ...(opts.customer
        ? { customer: opts.customer }
        : { customerEmail: 'cliente@exemplo.com.br' }),
      amount,
      currency: 'BRL',
      ...(cart === undefined ? {} : { cart }),
      items: lines.map((line) => ({
        product: line.product,
        variant: line.variant,
        quantity: line.quantity,
        title: 'Vela da compra',
        variantTitle: line.variantTitle,
        unitPrice: UNIT,
      })),
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { paymentId, reference: crypto.randomUUID() },
    },
  })
  const payment = {
    id: paymentId,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: amount / 100,
    currency_id: 'BRL',
    external_reference: tx.mercadopago!.reference!,
    ...opts.mp,
  } as PaymentResponse
  return { tx, cart, payment }
}

const settle = async (payment: PaymentResponse) =>
  settlePayment(await createLocalReq({}, payload), payment)

const stockOf = async (collection: 'products' | 'variants', id: number) =>
  (
    await payload.db.findOne<{ id: number; inventory?: number | null }>({
      collection,
      where: { id: { equals: id } },
    })
  )?.inventory

const orderOf = async (txID: number) =>
  (
    await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { equals: txID } },
    })
  ).docs

const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
const cartOf = (id: number) => payload.findByID({ collection: 'carts', id, depth: 0 })

/** Os logs de um nível, calados, só com o que a loja escreveu. */
const logged = (level: 'error' | 'warn') => {
  const spy = vi.spyOn(payload.logger, level).mockImplementation(() => undefined)
  return {
    spy,
    entries: () => spy.mock.calls.map(([entry]) => entry as unknown as Record<string, unknown>),
    messages: () => spy.mock.calls.map(([entry]) => (entry as unknown as { msg?: string }).msg),
  }
}

/** Pedidos parados numa trava da tabela dos produtos (outra suíte no mesmo banco não conta). */
const waitingLocks = async () => {
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where not l.granted and a.datname = current_database() and a.query ilike '%"products"%'`,
  )
  return (rows[0] as { n: number }).n
}

const NO_STOCK_LOG = 'Pedido pago sem estoque: reembolsar'
const DOUBLE_LOG = 'Possível cobrança dupla: reembolsar'

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload)
})
afterEach(() => {
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('tudo ou nada', () => {
  test('o pedido não grava: a baixa do estoque e o carrinho comprado são desfeitos, e a tentativa segue aberta', async () => {
    const [vela, guia] = [await product(5), await product(7)]
    const { tx, cart, payment } = await attempt([
      { product: vela, quantity: 2 },
      { product: guia, quantity: 3 },
    ])
    logged('error')
    const create = payload.create.bind(payload)
    vi.spyOn(payload, 'create').mockImplementation(((args: { collection: string }) =>
      args.collection === 'orders'
        ? Promise.reject(new Error('pedido fora do ar'))
        : create(args as never)) as never)
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    vi.restoreAllMocks()
    expect([await stockOf('products', vela), await stockOf('products', guia)]).toEqual([5, 7])
    expect((await cartOf(cart!)).purchasedAt ?? null).toBeNull()
    expect((await reload(tx.id)).status).toBe('pending')
    expect(await orderOf(tx.id)).toEqual([])
    // O reenvio do aviso cria o pedido, com a baixa uma vez só.
    expect(await settle(payment)).toBe('order-created')
    expect([await stockOf('products', vela), await stockOf('products', guia)]).toEqual([3, 4])
  })

  test('faltou o último de 3 itens: todas as baixas voltam, na quantidade de cada um, e o pedido nasce marcado', async () => {
    const [vela, guia, ervas] = [await product(10), await product(10), await product(1)]
    const { tx, payment } = await attempt([
      { product: vela, quantity: 3 },
      { product: guia, quantity: 4 },
      { product: ervas, quantity: 2 },
    ])
    logged('error')
    expect(await settle(payment)).toBe('order-created')
    expect(await Promise.all([vela, guia, ervas].map((id) => stockOf('products', id)))).toEqual([
      10, 10, 1,
    ])
    const [order] = await orderOf(tx.id)
    expect(order!.stockIssue).toBe(STOCK_ISSUE)
    expect(order!.items!.map((item) => item.quantity)).toEqual([3, 4, 2])
  })

  test('o mesmo item em 2 linhas: baixa a soma; se a soma não cabe, nada é baixado', async () => {
    const vela = await product(4)
    const twice = [
      { product: vela, quantity: 2 },
      { product: vela, quantity: 2 },
    ]
    const fits = await attempt(twice)
    expect(await settle(fits.payment)).toBe('order-created')
    expect(await stockOf('products', vela)).toBe(0)
    expect((await orderOf(fits.tx.id))[0]!.stockIssue ?? null).toBeNull()

    const guia = await product(3)
    const short = await attempt([
      { product: guia, quantity: 2 },
      { product: guia, quantity: 2 },
    ])
    logged('error')
    expect(await settle(short.payment)).toBe('order-created')
    expect(await stockOf('products', guia)).toBe(3)
    expect((await orderOf(short.tx.id))[0]!.stockIssue).toBe(STOCK_ISSUE)
  })

  test('as baixas seguem sempre a mesma ordem: produtos por id, depois variações por id', async () => {
    const first = await variant(5)
    const second = await variant(5)
    const [vela, guia] = [await product(5), await product(5)]
    const { payment } = await attempt([
      { ...second, quantity: 1, variantTitle: 'Cor: Branca' },
      { product: guia, quantity: 1 },
      { ...first, quantity: 1, variantTitle: 'Cor: Branca' },
      { product: vela, quantity: 1 },
    ])
    const updates = vi.spyOn(payload.db, 'updateOne')
    expect(await settle(payment)).toBe('order-created')
    const taken = updates.mock.calls
      .map(([args]) => args)
      .filter(
        (args) =>
          (args.collection === 'products' || args.collection === 'variants') &&
          JSON.stringify(args.data).includes('"$inc":-1'),
      )
      .map((args) => [
        args.collection,
        (args.where as { and: [{ id: { equals: number } }] }).and[0].id.equals,
      ])
    expect(taken).toEqual([
      ['products', vela],
      ['products', guia],
      ['variants', first.variant],
      ['variants', second.variant],
    ])
  })
})

describe('dois pagamentos pelo último item', () => {
  test('ao mesmo tempo: o 2º espera a baixa do 1º; um pedido normal, o outro marcado, estoque 0', async () => {
    const vela = await product(1)
    const one = await attempt([{ product: vela, quantity: 1 }])
    const other = await attempt([{ product: vela, quantity: 1 }])
    logged('error')
    // O 1º baixa e segura a linha do produto até o commit.
    const first = await createLocalReq({}, payload)
    await initTransaction(first)
    let answered = false
    let second: Promise<SettleResult>
    try {
      expect(await settlePayment(first, one.payment)).toBe('order-created')
      second = settle(other.payment).finally(() => (answered = true))
      // O sinal: o 2º parado na trava do produto (ou já respondido, que é o defeito).
      await vi.waitFor(async () => expect(answered || (await waitingLocks()) > 0).toBe(true), 4_000)
      expect(answered).toBe(false)
    } finally {
      await commitTransaction(first)
    }
    expect(await second).toBe('order-created')
    expect(await stockOf('products', vela)).toBe(0)
    expect((await orderOf(one.tx.id))[0]!.stockIssue ?? null).toBeNull()
    expect((await orderOf(other.tx.id))[0]!.stockIssue).toBe(STOCK_ISSUE)
  })
})

describe('o retrato da compra', () => {
  test('o produto muda de nome e de preço com o pagamento aberto: o pedido guarda os da compra', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 2 }])
    await payload.update({
      collection: 'products',
      id: vela,
      data: { title: 'Vela com nome novo', priceInBRL: 9900 },
      context,
    })
    expect(await settle(payment)).toBe('order-created')
    const [order] = await orderOf(tx.id)
    expect(order!.items!.map((item) => [item.title, item.unitPrice, item.quantity])).toEqual([
      ['Vela da compra', UNIT, 2],
    ])
    expect(order!.amount).toBe(2 * UNIT)
  })

  test('a tentativa de uma conta: o pedido nasce dessa conta, sem o e-mail de convidada', async () => {
    const buyer = await customer()
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], {
      customer: buyer.id,
    })
    expect(await settle(payment)).toBe('order-created')
    const [order] = await orderOf(tx.id)
    expect(order!.customer).toBe(buyer.id)
    expect(order!.customerEmail ?? null).toBeNull()
  })

  test('a tentativa de convidada: o pedido nasce com o e-mail dela, sem conta', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }])
    expect(await settle(payment)).toBe('order-created')
    const [order] = await orderOf(tx.id)
    expect(order!.customer ?? null).toBeNull()
    expect(order!.customerEmail).toBe('cliente@exemplo.com.br')
  })
})

describe('o item mudou com o pagamento aberto', () => {
  test('produto apagado de vez: nada é baixado, e o pedido nasce marcado, com a causa e a linha do pedido no log', async () => {
    const [vela, guia] = [await product(5), await product(5)]
    const { tx, payment } = await attempt([
      { product: vela, quantity: 1 },
      { product: guia, quantity: 1 },
    ])
    await payload.delete({ collection: 'products', id: guia, context })
    const errors = logged('error')
    expect(await settle(payment)).toBe('order-created')
    expect(await stockOf('products', vela)).toBe(5)
    expect((await orderOf(tx.id))[0]!.stockIssue).toBe(STOCK_ISSUE)
    const [order] = await orderOf(tx.id)
    // O item apagado não tem mais id: a linha do pedido (a 2ª) é o que o identifica.
    expect(errors.entries().filter((entry) => entry.msg === NO_STOCK_LOG)).toEqual([
      {
        msg: NO_STOCK_LOG,
        orderID: order!.id,
        transactionID: tx.id,
        reason: 'item-apagado',
        line: 2,
        wanted: 1,
      },
    ])
  })

  test('variação apagada de vez: nunca baixa o produto no lugar dela', async () => {
    const item = await variant(5)
    const { tx, payment } = await attempt([{ ...item, quantity: 1, variantTitle: 'Cor: Branca' }])
    await payload.delete({ collection: 'variants', id: item.variant, context })
    await payload.db.updateOne({
      collection: 'products',
      where: { id: { equals: item.product } },
      data: { inventory: 3 },
    })
    const errors = logged('error')
    expect(await settle(payment)).toBe('order-created')
    expect(await stockOf('products', item.product)).toBe(3)
    expect((await orderOf(tx.id))[0]!.stockIssue).toBe(STOCK_ISSUE)
    expect(errors.entries().find((entry) => entry.msg === NO_STOCK_LOG)).toMatchObject({
      reason: 'variacao-apagada',
      line: 1,
      itemCollection: 'products',
      itemID: item.product,
    })
  })

  test('faltou estoque: o log diz a linha do pedido, o item e quanto era pedido, e nada é baixado', async () => {
    const [vela, guia] = [await product(5), await product(1)]
    const { tx, payment } = await attempt([
      { product: vela, quantity: 1 },
      { product: guia, quantity: 2 },
    ])
    const errors = logged('error')
    expect(await settle(payment)).toBe('order-created')
    const [order] = await orderOf(tx.id)
    expect([await stockOf('products', vela), await stockOf('products', guia)]).toEqual([5, 1])
    expect(errors.entries().filter((entry) => entry.msg === NO_STOCK_LOG)).toEqual([
      {
        msg: NO_STOCK_LOG,
        orderID: order!.id,
        transactionID: tx.id,
        reason: 'sem-estoque',
        line: 2,
        itemCollection: 'products',
        itemID: guia,
        wanted: 2,
      },
    ])
  })

  test('produto na lixeira ou despublicado: a compra paga vale, baixa e vira pedido normal', async () => {
    const [trashed, unpublished] = [await product(5), await product(5)]
    const { tx, payment } = await attempt([
      { product: trashed, quantity: 1 },
      { product: unpublished, quantity: 2 },
    ])
    await payload.update({
      collection: 'products',
      id: trashed,
      data: { deletedAt: new Date().toISOString() },
      context,
    })
    await payload.update({
      collection: 'products',
      id: unpublished,
      data: { _status: 'draft' },
      context,
    })
    expect(await settle(payment)).toBe('order-created')
    expect([await stockOf('products', trashed), await stockOf('products', unpublished)]).toEqual([
      4, 3,
    ])
    expect((await orderOf(tx.id))[0]!.stockIssue ?? null).toBeNull()
  })
})

describe('os alertas de dinheiro só saem com o pedido gravado', () => {
  const failCommitOnce = () =>
    vi.spyOn(payload.db, 'commitTransaction').mockRejectedValueOnce(new Error('commit falhou'))

  test('sem estoque: a gravação falha e nenhum log manda reembolsar; gravou, o log sai depois', async () => {
    const vela = await product(0)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }])
    const errors = logged('error')
    failCommitOnce()
    await expect(settle(payment)).rejects.toThrow('commit falhou')
    expect(errors.messages()).not.toContain(NO_STOCK_LOG)
    expect(await orderOf(tx.id)).toEqual([])

    const commits = vi.spyOn(payload.db, 'commitTransaction')
    expect(await settle(payment)).toBe('order-created')
    const at = errors.spy.mock.invocationCallOrder[errors.messages().indexOf(NO_STOCK_LOG)]!
    expect(at).toBeGreaterThan(Math.max(...commits.mock.invocationCallOrder))
  })

  test('pagamento em dobro: a gravação falha e nenhum log manda reembolsar', async () => {
    const vela = await product(5)
    const first = await attempt([{ product: vela, quantity: 1 }])
    expect(await settle(first.payment)).toBe('order-created')
    const again = await attempt([{ product: vela, quantity: 1 }], { cart: first.cart })
    const errors = logged('error')
    failCommitOnce()
    await expect(settle(again.payment)).rejects.toThrow('commit falhou')
    expect(errors.messages()).not.toContain(DOUBLE_LOG)

    expect(await settle(again.payment)).toBe('order-created')
    expect(errors.messages()).toContain(DOUBLE_LOG)
    expect((await orderOf(again.tx.id))[0]!.stockIssue).toBe(DOUBLE_PAYMENT)
    expect(await stockOf('products', vela)).toBe(4)
  })
})

describe('o que o Mercado Pago manda fora do formato não impede o pedido', () => {
  test('data ilegível e parcelas que não são número inteiro: o pedido nasce, sem elas, com um aviso no log', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], {
      mp: { date_last_updated: 'ontem à tarde', installments: 'duas' },
    })
    const warns = logged('warn')
    expect(await settle(payment)).toBe('order-created')
    const saved = (await reload(tx.id)).mercadopago!
    expect([saved.approvedAt ?? null, saved.installments ?? null]).toEqual([null, null])
    expect(warns.entries()).toContainEqual({
      msg: 'Aprovação do Mercado Pago com campo fora do formato: gravada sem ele',
      transactionID: tx.id,
      paymentId: String(payment.id),
      fields: ['approvedAt', 'installments'],
    })
  })

  test('data e parcelas no formato: gravadas', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], {
      mp: { date_last_updated: '2026-12-01T10:00:00.000-03:00', installments: 3 },
    })
    expect(await settle(payment)).toBe('order-created')
    const saved = (await reload(tx.id)).mercadopago!
    expect([saved.approvedAt, saved.installments]).toEqual(['2026-12-01T13:00:00.000Z', 3])
  })
})

describe('a sobra do carrinho', () => {
  test('vai para um carrinho novo da conta, com o subtotal pela regra do carrinho: variação pelo preço dela, item fora de venda conta 0', async () => {
    const buyer = await customer()
    const [paid, extra, offSale] = [await product(5), await product(5), await product(5)]
    const colored = await variant(5)
    const { payment, cart } = await attempt([{ product: paid, quantity: 1 }], {
      customer: buyer.id,
      cartItems: [
        { product: paid, quantity: 1 },
        { product: extra, quantity: 2 },
        { product: offSale, quantity: 1 },
        { ...colored, quantity: 1 },
      ],
    })
    await payload.update({
      collection: 'products',
      id: offSale,
      data: { _status: 'draft' },
      context,
    })
    expect(await settle(payment)).toBe('order-created')
    expect((await cartOf(cart!)).purchasedAt).toBeTruthy()
    const { docs } = await payload.find({
      collection: 'carts',
      depth: 0,
      where: { and: [{ customer: { equals: buyer.id } }, { id: { not_equals: cart } }] },
    })
    expect(docs).toHaveLength(1)
    expect(
      docs[0]!.items!.map((line) => [line.product, line.variant ?? null, line.quantity]),
    ).toEqual([
      [extra, null, 2],
      [offSale, null, 1],
      [colored.product, colored.variant, 1],
    ])
    expect(docs[0]!.subtotal).toBe(2 * UNIT + 0 + 990)
  })
})

describe('casos que não deviam existir ficam à vista no log', () => {
  test('tentativa paga sem itens: o pedido nasce, com um erro no log', async () => {
    const { tx, payment } = await attempt([], { amount: 1500 })
    const errors = logged('error')
    expect(await settle(payment)).toBe('order-created')
    expect(await orderOf(tx.id)).toHaveLength(1)
    expect(errors.entries()).toContainEqual({
      msg: 'Pedido pago sem itens na tentativa: conferir',
      orderID: (await orderOf(tx.id))[0]!.id,
      transactionID: tx.id,
    })
  })

  test('tentativa paga sem carrinho: o pedido nasce e baixa o estoque, com um aviso no log', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], { cartItems: null })
    const warns = logged('warn')
    expect(await settle(payment)).toBe('order-created')
    expect(await stockOf('products', vela)).toBe(4)
    expect(warns.entries()).toContainEqual({
      msg: 'Tentativa paga sem carrinho: sem conferência de pagamento em dobro nem dos outros Pix',
      transactionID: tx.id,
    })
  })

  test('o aviso ao dono que não entra na fila dentro de uma transação sobe o erro, mesmo se ela for encerrada no meio', async () => {
    const req = await createLocalReq({}, payload)
    await initTransaction(req)
    const transactionID = req.transactionID
    logged('error')
    vi.spyOn(payload.jobs, 'queue').mockImplementation((() => {
      delete req.transactionID
      return Promise.reject(new Error('fila fora do ar'))
    }) as never)
    try {
      await expect(queueOwnerAlert(req, { kind: 'sem-estoque', order: 1 })).rejects.toThrow(
        'fila fora do ar',
      )
    } finally {
      req.transactionID = transactionID
      await commitTransaction(req)
    }
  })
})

describe('a criação do pedido falha: a causa vai ao log e, passado o prazo, o dono é avisado', () => {
  beforeEach(async () => {
    await clearPaymentJobs(payload)
    await clearPaymentAlertMarks(payload)
  })

  const FAILED_LOG = 'Pagamento aprovado: falha ao criar o pedido'
  const ALERT_FAILED_LOG = 'Pagamento aprovado: falha ao avisar o dono do pedido não criado'
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  /** A aprovação lida no Mercado Pago, há `minutes` minutos. */
  const approved = (minutes: number) => ({ mp: { date_last_updated: minutesAgo(minutes) } })

  /** A gravação do pedido falha com `error`: `times` vezes, ou sempre. */
  const failOrder = (error: unknown = new Error('pedido fora do ar'), times = Infinity) => {
    const create = payload.create.bind(payload)
    let left = times
    return vi
      .spyOn(payload, 'create')
      .mockImplementation(((args: { collection: string }) =>
        args.collection === 'orders' && left-- > 0
          ? Promise.reject(error)
          : create(args as never)) as never)
  }

  const notCreated = async () =>
    (await queuedOwnerAlerts(payload)).filter((alert) => alert.kind === 'pedido-nao-criado')

  /** A tentativa nasceu há `minutes` minutos (direto no banco: a data de criação não se edita). */
  const bornAgo = (id: number, minutes: number) =>
    (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`update transactions set created_at = ${minutesAgo(minutes)} where id = ${id}`,
    )

  test('aprovado há 31 minutos: 1 aviso na fila, só com a tentativa e o pagamento; o erro sobe e nada fica gravado', async () => {
    const vela = await product(5)
    const { tx, cart, payment } = await attempt([{ product: vela, quantity: 2 }], approved(31))
    const errors = logged('error')
    failOrder()
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([
      { kind: 'pedido-nao-criado', transaction: tx.id, payment: String(payment.id) },
    ])
    expect(errors.entries()).toContainEqual({
      msg: FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      stage: 'pedido',
      errorName: 'Error',
    })
    expect(await stockOf('products', vela)).toBe(5)
    expect((await cartOf(cart!)).purchasedAt ?? null).toBeNull()
    expect(await reload(tx.id)).toMatchObject({ status: 'pending', paymentIssue: null })
    expect(await orderOf(tx.id)).toEqual([])
  })

  test('aprovado há 5 minutos: nenhum aviso (o Mercado Pago reenvia e a loja tenta de novo); a causa e a etapa vão ao log', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(5))
    const errors = logged('error')
    failOrder()
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect(errors.entries()).toEqual([
      {
        msg: FAILED_LOG,
        transactionID: tx.id,
        paymentId: String(payment.id),
        stage: 'pedido',
        errorName: 'Error',
      },
    ])
  })

  test('o prazo é de 30 minutos, como o e-mail diz: com 29 não avisa, com 31 avisa', async () => {
    const vela = await product(5)
    const early = await attempt([{ product: vela, quantity: 1 }], approved(29))
    const late = await attempt([{ product: vela, quantity: 1 }], approved(31))
    logged('error')
    failOrder()
    await expect(settle(early.payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([])
    await expect(settle(late.payment)).rejects.toThrow('pedido fora do ar')
    expect((await notCreated()).map((alert) => alert.transaction)).toEqual([late.tx.id])
  })

  test('falha 3 vezes depois do prazo: 1 aviso só, e o log da causa nas 3', async () => {
    const vela = await product(5)
    const { payment } = await attempt([{ product: vela, quantity: 1 }], approved(40))
    const errors = logged('error')
    failOrder()
    for (let i = 0; i < 3; i++) await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toHaveLength(1)
    expect(errors.messages().filter((msg) => msg === FAILED_LOG)).toHaveLength(3)
  })

  test('a fila recusa o aviso: sobe o erro da liquidação, a falha de avisar vai ao log, e a falha seguinte avisa', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    const errors = logged('error')
    failOrder()
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(new Error('fila fora do ar'))
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([])
    expect(errors.entries()).toContainEqual({
      msg: ALERT_FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      errorName: 'Error',
    })
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toHaveLength(1)
  })

  test('sem a hora da aprovação: o prazo conta da criação da tentativa', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }])
    logged('error')
    failOrder()
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([])
    await bornAgo(tx.id, 31)
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toHaveLength(1)
  })

  test('tentativa antiga com a aprovação de agora (Pix pago tarde): nenhum aviso', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(2))
    await bornAgo(tx.id, 300)
    logged('error')
    failOrder()
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([])
  })

  test('o log leva os nomes dos campos recusados e nunca o valor', async () => {
    const CPF = '529.982.247-25'
    const EMAIL = 'cliente-da-compra@exemplo.com.br'
    const long = 'x'.repeat(48)
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(5))
    const errors = logged('error')
    const warns = logged('warn')
    failOrder(
      new ValidationError({
        collection: 'orders',
        errors: [
          { path: 'items.0.quantity', message: `valor ${CPF} de ${EMAIL} recusado` },
          { path: long, message: EMAIL },
          { path: EMAIL, message: 'caminho que não é nome' },
        ],
      }),
    )
    await expect(settle(payment)).rejects.toThrow(ValidationError)
    expect(errors.entries()).toEqual([
      {
        msg: FAILED_LOG,
        transactionID: tx.id,
        paymentId: String(payment.id),
        stage: 'pedido',
        errorName: 'ValidationError',
        fields: ['items.0.quantity', long],
      },
    ])
    const everything = JSON.stringify([...errors.entries(), ...warns.entries()])
    expect(everything).not.toContain(CPF)
    expect(everything).not.toContain(EMAIL)
    expect(everything).not.toContain('@')
  })

  test('erro do banco: o código e, quando ele diz, a coluna, a restrição e a tabela, sem os parâmetros da consulta', async () => {
    const EMAIL = 'cliente-da-compra@exemplo.com.br'
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(5))
    const errors = logged('error')
    const dbError = (cause: Record<string, unknown>) =>
      Object.assign(new Error(`Failed query: insert …\nparams: ${EMAIL}`), {
        params: [EMAIL],
        cause: Object.assign(new Error(`Key (customer_email)=(${EMAIL}) já existe`), {
          detail: `Key (customer_email)=(${EMAIL})`,
          ...cause,
        }),
      })
    const create = failOrder(dbError({ code: '22003' }))
    await expect(settle(payment)).rejects.toThrow('Failed query')
    create.mockRestore()
    failOrder(
      dbError({
        code: '23502',
        column: 'customer_email',
        constraint: 'orders_customer_email_check',
        table: 'orders',
      }),
    )
    await expect(settle(payment)).rejects.toThrow('Failed query')
    const base = {
      msg: FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      stage: 'pedido',
      errorName: 'Error',
    }
    expect(errors.entries()).toEqual([
      { ...base, code: '22003' },
      {
        ...base,
        code: '23502',
        column: 'customer_email',
        constraint: 'orders_customer_email_check',
        table: 'orders',
      },
    ])
    expect(JSON.stringify(errors.entries())).not.toContain('@')
  })

  test('depois do aviso a liquidação dá certo: o pedido nasce normal, sem aviso novo', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 2 }], approved(31))
    const errors = logged('error')
    failOrder(undefined, 1)
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toHaveLength(1)
    expect(await settle(payment)).toBe('order-created')
    expect(await orderOf(tx.id)).toHaveLength(1)
    expect((await orderOf(tx.id))[0]!.stockIssue ?? null).toBeNull()
    expect(await stockOf('products', vela)).toBe(3)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
    expect(errors.messages().filter((msg) => msg === FAILED_LOG)).toHaveLength(1)
  })

  test('tentativa já encerrada, aprovada depois, com a marca falhando uma vez: nenhum "pedido não criado"; a leitura seguinte avisa só do "aprovado sem pedido"', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'cancelled' } })
    const errors = logged('error')
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(new Error('fila fora do ar'))
    await expect(settle(payment)).rejects.toThrow('fila fora do ar')
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect(errors.messages()).not.toContain(FAILED_LOG)
    expect(await settle(payment)).toBe('ignored')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: String(payment.id) },
    ])
  })

  test('outra liquidação já gravou o pedido quando esta, que caiu depois do prazo, decide o aviso: só o log', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    const errors = logged('error')
    failOrder(undefined, 1)
    // A outra liquidação entra e termina logo depois de esta ser desfeita, antes de ela decidir o
    // aviso. A que ainda não gravou não é vista: o aviso pode sair logo antes do pedido.
    const rollback = payload.db.rollbackTransaction.bind(payload.db)
    let other: Promise<SettleResult> | undefined
    vi.spyOn(payload.db, 'rollbackTransaction').mockImplementation(async (id) => {
      await rollback(id)
      other ??= settle(payment)
      await other
    })
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await other).toBe('order-created')
    expect(await orderOf(tx.id)).toHaveLength(1)
    expect(await notCreated()).toEqual([])
    expect(errors.messages()).toContain(FAILED_LOG)
  })

  test('o commit valeu e só a resposta dele se perdeu: o pedido existe, e nenhum aviso sai', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    const errors = logged('error')
    const commit = payload.db.commitTransaction.bind(payload.db)
    vi.spyOn(payload.db, 'commitTransaction').mockImplementationOnce(async (id) => {
      await commit(id)
      throw new Error('conexão caiu na resposta')
    })
    await expect(settle(payment)).rejects.toThrow('conexão caiu na resposta')
    expect(await orderOf(tx.id)).toHaveLength(1)
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(await notCreated()).toEqual([])
    expect(errors.entries()).toContainEqual({
      msg: FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      stage: 'commit',
      errorName: 'Error',
    })
  })

  test('o pedido já existe e só falta ligá-lo à tentativa (dado antigo), e o fechamento falha depois do prazo: o log, sem o aviso de "pedido não criado"', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    expect(await settle(payment)).toBe('order-created')
    // A tentativa volta a aberta, sem o pedido, como uma gravação antiga a deixava.
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`update transactions set status = 'pending', order_id = null where id = ${tx.id}`,
    )
    await clearPaymentJobs(payload)
    const errors = logged('error')
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(((args: {
      collection: string
      data: { status?: string }
    }) =>
      args.collection === 'transactions' && args.data.status === 'succeeded'
        ? Promise.reject(new Error('fechamento falhou'))
        : updateOne(args as never)) as never)
    await expect(settle(payment)).rejects.toThrow('fechamento falhou')
    expect(await notCreated()).toEqual([])
    expect(errors.entries()).toContainEqual({
      msg: FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      stage: 'fechamento',
      errorName: 'Error',
    })
    vi.restoreAllMocks()
    expect(await settle(payment)).toBe('already-settled')
    expect(await orderOf(tx.id)).toHaveLength(1)
  })

  test('a tentativa é cancelada enquanto a liquidação cai depois do prazo: nenhum "pedido não criado" (o aviso dela é o do "aprovado sem pedido")', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    logged('error')
    failOrder()
    const rollback = payload.db.rollbackTransaction.bind(payload.db)
    let cancelled = false
    vi.spyOn(payload.db, 'rollbackTransaction').mockImplementation(async (id) => {
      await rollback(id)
      if (cancelled) return
      cancelled = true
      await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'cancelled' } })
    })
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([])
  })

  test('liquidação dentro da transação de quem chama: só o log, sem aviso, mesmo com a transação já encerrada pela gravação que falhou', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    const errors = logged('error')
    const req = await createLocalReq({}, payload)
    await initTransaction(req)
    // Como o Payload faz quando uma gravação falha no banco: encerra a transação do `req` antes
    // de o erro subir. Sem ela, um aviso entraria numa transação nova, fora da de quem chamou.
    const create = payload.create.bind(payload)
    vi.spyOn(payload, 'create').mockImplementation((async (args: { collection: string }) => {
      if (args.collection !== 'orders') return create(args as never)
      await killTransaction(req)
      throw new Error('pedido fora do ar')
    }) as never)
    const queue = vi.spyOn(payload.jobs, 'queue')
    try {
      await expect(settlePayment(req, payment)).rejects.toThrow('pedido fora do ar')
    } finally {
      await killTransaction(req)
    }
    expect(queue).not.toHaveBeenCalled()
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect(errors.entries()).toContainEqual({
      msg: FAILED_LOG,
      transactionID: tx.id,
      paymentId: String(payment.id),
      stage: 'pedido',
      errorName: 'Error',
    })
  })

  test('tentativa recusada que o Mercado Pago aprova depois, com a criação falhando: avisa como a aberta', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(31))
    await payload.update({ collection: 'transactions', id: tx.id, data: { status: 'failed' } })
    logged('error')
    failOrder()
    await expect(settle(payment)).rejects.toThrow('pedido fora do ar')
    expect(await notCreated()).toEqual([
      { kind: 'pedido-nao-criado', transaction: tx.id, payment: String(payment.id) },
    ])
    expect((await reload(tx.id)).status).toBe('failed')
  })

  test('falha depois de o pedido gravado (o log do aviso cai): não é "pedido não criado", nem com o prazo passado', async () => {
    const vela = await product(5)
    const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], {
      cartItems: null,
      ...approved(31),
    })
    const errors = logged('error')
    // A tentativa sem carrinho deixa um aviso para depois do commit.
    vi.spyOn(payload.logger, 'warn').mockImplementation(() => {
      throw new Error('log fora do ar')
    })
    await expect(settle(payment)).rejects.toThrow('log fora do ar')
    expect(await orderOf(tx.id)).toHaveLength(1)
    expect(errors.messages()).not.toContain(FAILED_LOG)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  describe('o log diz a etapa em que a criação parou', () => {
    const updateFails = (when: (args: { collection: string; data: unknown }) => boolean) => {
      const updateOne = payload.db.updateOne.bind(payload.db)
      vi.spyOn(payload.db, 'updateOne').mockImplementation(((args: {
        collection: string
        data: unknown
      }) =>
        when(args) ? Promise.reject(new Error('etapa falhou')) : updateOne(args as never)) as never)
    }
    const statusOf = (data: unknown) => (data as { status?: string }).status

    test.each([
      [
        'tomada',
        () =>
          updateFails((a) => a.collection === 'transactions' && statusOf(a.data) === 'processing'),
      ],
      ['carrinho', () => updateFails((a) => a.collection === 'carts')],
      ['estoque', () => updateFails((a) => a.collection === 'products')],
      [
        'fechamento',
        () =>
          updateFails((a) => a.collection === 'transactions' && statusOf(a.data) === 'succeeded'),
      ],
      [
        'aviso',
        () => vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(new Error('etapa falhou')),
      ],
      [
        'commit',
        () =>
          vi
            .spyOn(payload.db, 'commitTransaction')
            .mockRejectedValueOnce(new Error('etapa falhou')),
      ],
    ] as const)('%s', async (stage, breakIt) => {
      const vela = await product(5)
      const { tx, payment } = await attempt([{ product: vela, quantity: 1 }], approved(5))
      const errors = logged('error')
      breakIt()
      await expect(settle(payment)).rejects.toThrow('etapa falhou')
      expect(errors.entries()).toContainEqual({
        msg: FAILED_LOG,
        transactionID: tx.id,
        paymentId: String(payment.id),
        stage,
        errorName: 'Error',
      })
      vi.restoreAllMocks()
      expect((await reload(tx.id)).status).toBe('pending')
      expect(await stockOf('products', vela)).toBe(5)
    })
  })
})
