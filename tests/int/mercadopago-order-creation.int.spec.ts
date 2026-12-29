// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  type Payload,
} from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { DOUBLE_PAYMENT, STOCK_ISSUE } from '@/lib/orderIssue'
import { queueOwnerAlert } from '@/payments/jobs/ownerAlert'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { type SettleResult, settlePayment } from '@/payments/mercadopago/settle'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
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
