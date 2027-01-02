import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { revalidateTag } from 'next/cache'
import { createLocalReq, getPayload, type Payload } from 'payload'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest'

import { withItemSnapshot } from '@/fields/itemSnapshot'
import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import { BAD_SIGNATURE_LOG_MS, resetBadSignatureLog } from '@/payments/mercadopago/webhook'
import { cancelPix } from '@/payments/mercadopago/initiate/previousAttempts'
import { queueDiscardedPix, runOtherPix } from '@/payments/jobs/otherPixTask'
import { tryRequest } from '@/payments/jobs/tries'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import { moneyAlertOf, settlePayment } from '@/payments/mercadopago/settle'
import type { Cart, Transaction } from '@/payload-types'

import { BUYER_CPF, storedCheckoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { type NotifyOptions, webhookRequest } from '../helpers/mercadopagoWebhook'
import {
  clearPaymentAlertMarks,
  clearPaymentJobs,
  queuedOtherPix,
  queuedOwnerAlerts,
  runOtherPixJobs,
  laterOtherPix,
  dueOtherPixJobs,
} from '../helpers/paymentQueue'

/** O "adiantar a fila" (o `after` do Next), espiado: o teste roda a fila na mão. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

/**
 * Webhook do MP: assinatura (x-signature) validada, status lido sempre da API do MP,
 * liquidação idempotente e baixa de estoque atômica. O pedido só nasce aqui.
 */
let payload: Payload
const startedAt = new Date()
const SECRET = 'segredo-de-teste-do-webhook'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
/**
 * Dado do comprador que uma resposta do Mercado Pago pode trazer a mais. O tipo que a loja
 * lê não o tem; ele entra nos dublês para provar que nenhum log o leva.
 */
const PAYER_FROM_MP = { payer: { email: 'cliente@exemplo.com.br' } }
let payments: Map<string, Partial<PaymentResponse>>
let getCalls: number
/** Cancelamentos pedidos ao MP, e a resposta dele (o padrão: cancela o pagamento guardado). */
let cancelled: string[]
let cancelPaid: (id: string) => Promise<Partial<PaymentResponse>>

const gateway = (): MercadoPagoGateway => ({
  async createPayment() {
    throw new Error('não usado aqui')
  },
  async getPayment(id) {
    getCalls++
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    if (p instanceof Error) throw p // falha simulada do MP (rede, 5xx)
    return p as PaymentResponse
  },
  // Só o pagamento da loja no ar confere a conta (account.ts): aqui, nunca.
  async getAccount() {
    throw new Error('não usado aqui')
  },
  async cancelPayment(id) {
    cancelled.push(id)
    return (await cancelPaid(id)) as PaymentResponse
  },
  // Só o reembolso e a contestação de uma compra marcada buscam (`confirmHeldRefund`).
  async searchPayments(reference) {
    return [...payments.values()].filter(
      (p): p is PaymentResponse => !(p instanceof Error) && p.external_reference === reference,
    )
  },
})
const handler = mercadoPagoAdapter({ gateway }).endpoints!.find(
  (e) => e.path === '/webhooks',
)!.handler

/** Notificação assinada (tests/helpers/mercadopagoWebhook.ts); `secret` diferente testa a recusa. */
async function notify(paymentId: string, opts: Partial<NotifyOptions> = {}) {
  return handler(await webhookRequest(payload, paymentId, { secret: SECRET, ...opts }))
}

let productID: number
async function product(inventory: number) {
  return (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Guia de miçangas',
        slug: `guia-${Date.now()}-${Math.random()}`,
        _status: 'published',
        ...shippingData(),
        inventory,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
}

/** Transação pendente como o initiatePayment deixa, e o pagamento correspondente no MP. */
async function pending(
  paymentId: string,
  opts: {
    quantity?: number
    product?: number
    mp?: Partial<PaymentResponse>
    cart?: Cart
    status?: Transaction['status']
    /** Pix com QR mostrado (o meio gravado na tentativa). */
    pix?: boolean
  } = {},
) {
  const quantity = opts.quantity ?? 1
  const cart =
    opts.cart ??
    (await payload.create({
      collection: 'carts',
      data: { items: [{ product: opts.product ?? productID, quantity }], currency: 'BRL' },
    }))
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000 * quantity,
      currency: 'BRL',
      cart: cart.id,
      // Nome e preço da compra, como o initiatePayment grava (retrato do item).
      items: [
        {
          product: opts.product ?? productID,
          quantity,
          title: 'Guia de miçangas',
          unitPrice: 5000,
        },
      ],
      paymentMethod: 'mercadopago',
      status: opts.status ?? 'pending',
      mercadopago: {
        paymentId,
        reference: crypto.randomUUID(),
        ...(opts.pix ? { paymentMethodId: 'pix' } : {}),
      },
    },
  })
  payments.set(paymentId, {
    id: paymentId,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: 50 * quantity,
    currency_id: 'BRL',
    external_reference: tx.mercadopago!.reference!,
    ...PAYER_FROM_MP,
    ...opts.mp,
  })
  return { tx, cart }
}

/** Erro do banco como o Drizzle o embrulha (a causa com o código do Postgres). */
const databaseError = (code: string) =>
  Object.assign(new Error('Failed query: select …'), {
    cause: Object.assign(new Error('banco indisponível'), { code }),
  })
const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
const ordersFor = (txID: number) =>
  payload.find({ collection: 'orders', depth: 0, where: { transactions: { equals: txID } } })
const stock = async (id: number) =>
  (await payload.findByID({ collection: 'products', id, depth: 0 })).inventory

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = await product(10)
})
beforeEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  payments = new Map()
  getCalls = 0
  cancelled = []
  cancelPaid = async (id) => ({
    ...payments.get(id),
    status: 'cancelled',
    status_detail: 'by_collector',
  })
})
afterEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

let seq = 9_000_000
const nextId = () => String(++seq)

describe('webhook do Mercado Pago: assinatura', () => {
  test.each([
    ['assinada com outro segredo', { secret: 'outro' }],
    ['sem x-signature', { signature: null }],
    ['ts velho (mais de 5 min)', { ts: Date.now() - 10 * 60_000 }],
    ['x-signature malformada', { signature: 'lixo' }],
  ])('%s → 401 e nada muda', async (_, opts) => {
    const id = nextId()
    const { tx } = await pending(id)
    const res = await notify(id, opts as never)
    expect(res.status).toBe(401)
    expect(getCalls).toBe(0)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test.each([
    ['ts em milissegundos (como na documentação do MP)', () => Date.now()],
    ['ts em segundos (como o SDK supõe)', () => Math.floor(Date.now() / 1000)],
  ])('%s → aceito', async (_, ts) => {
    const id = nextId()
    const { tx } = await pending(id, {
      mp: { status: 'pending', status_detail: 'pending_waiting_transfer' },
    })
    expect((await notify(id, { ts: ts() })).status).toBe(200)
    expect(getCalls).toBe(1)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test('avisos falsos em enxurrada: 1 linha de log por intervalo, com quantos chegaram (P-1136)', async () => {
    resetBadSignatureLog()
    const warn = vi.spyOn(payload.logger, 'warn')
    const bad = () =>
      warn.mock.calls.filter(([o]) =>
        /assinatura inválida/.test(String((o as { msg?: string })?.msg)),
      )
    try {
      const id = nextId()
      await pending(id)
      for (let i = 0; i < 4; i++) expect((await notify(id, { secret: 'outro' })).status).toBe(401)
      expect((await notify(id, { ts: Date.now() - 10 * 60_000 })).status).toBe(401)
      expect(bad()).toHaveLength(1)
      expect(bad()[0]![0]).toMatchObject({ count: 1 })
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + BAD_SIGNATURE_LOG_MS)
      await notify(id, { secret: 'outro', ts: Date.now() })
      expect(bad()).toHaveLength(2)
      // As 4 caladas e a que abriu o intervalo novo.
      expect(bad()[1]![0]).toMatchObject({ count: 5 })
    } finally {
      vi.restoreAllMocks()
      resetBadSignatureLog()
    }
  })

  test('ts velho em segundos → 401', async () => {
    const id = nextId()
    await pending(id)
    expect((await notify(id, { ts: Math.floor(Date.now() / 1000) - 600 })).status).toBe(401)
  })

  test('dois ts: assinatura válida de uma notificação velha com ts=agora na frente (replay) → 401, nada liquidado', async () => {
    const id = nextId()
    const { tx } = await pending(id)
    // Assinatura correta para o ts velho; o SDK do MP lê o último ts, o anti-replay leria o primeiro.
    const req = await webhookRequest(payload, id, { secret: SECRET, ts: Date.now() - 10 * 60_000 })
    req.headers.set('x-signature', `ts=${Date.now()},${req.headers.get('x-signature')}`)
    const res = await handler(req)
    expect(res.status).toBe(401)
    expect(getCalls).toBe(0)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  // O SDK lê o cabeçalho por vírgula, chave sem espaços e em minúsculas, valor sem espaços.
  test.each([
    ['TS=velho', (old: number) => `TS=${old}`],
    ['ts =velho', (old: number) => `ts =${old}`],
    ['ts= velho', (old: number) => `ts= ${old}`],
  ])(
    'dois ts escritos como o SDK aceita (ts=agora,v1=…,%s) → 401, nada liquidado',
    async (_, oldTs) => {
      const id = nextId()
      const { tx } = await pending(id)
      const old = Date.now() - 10 * 60_000
      const req = await webhookRequest(payload, id, { secret: SECRET, ts: old })
      const v1 = /v1=([0-9a-f]+)/.exec(req.headers.get('x-signature')!)![1]
      req.headers.set('x-signature', `ts=${Date.now()},v1=${v1},${oldTs(old)}`)
      const res = await handler(req)
      expect(res.status).toBe(401)
      expect(getCalls).toBe(0)
      expect((await reload(tx.id)).status).toBe('pending')
    },
  )

  test('sem segredo configurado → 503, nada muda', async () => {
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET
    const id = nextId()
    await pending(id)
    expect((await notify(id)).status).toBe(503)
    expect(getCalls).toBe(0)
  })

  test.each([
    // O evento antigo, da API de Payments: a loja só ouve o `order`.
    'payment',
    'merchant_order',
  ])('notificação de outro evento (%s) → 200 e ignorada, nada lido no MP', async (type) => {
    const id = nextId()
    const { tx } = await pending(id)
    const warn = vi.spyOn(payload.logger, 'warn')
    const res = await notify(id, { type })
    expect(res.status).toBe(200)
    expect(getCalls).toBe(0)
    // Fica um aviso com o tipo: se o painel estiver com o evento errado marcado, o log mostra.
    expect(warn.mock.calls.map(([entry]) => entry)).toEqual([
      { msg: 'Webhook do Mercado Pago: evento ignorado', type },
    ])
    expect((await payload.findByID({ collection: 'transactions', id: tx.id })).status).toBe(
      'pending',
    )
  })

  test('tipo que a loja não conhece → 200 e ignorada; o log diz "desconhecido", nunca o texto que veio (o tipo não é assinado)', async () => {
    const id = nextId()
    await pending(id)
    const warn = vi.spyOn(payload.logger, 'warn')
    const res = await notify(id, { type: 'lixo<script>' })
    expect(res.status).toBe(200)
    expect(getCalls).toBe(0)
    expect(warn.mock.calls.map(([entry]) => entry)).toEqual([
      { msg: 'Webhook do Mercado Pago: evento ignorado', type: 'desconhecido' },
    ])
  })

  test('aviso de order sem `data.id` (assinado): 400 e erro no log, nunca 200 calado; nada lido no MP', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notify('')
    expect(res.status).toBe(400)
    expect(getCalls).toBe(0)
    expect(error).toHaveBeenCalledWith({ msg: 'Webhook do Mercado Pago: aviso de order sem o id' })
  })

  test('moeda diferente de BRL: o aprovado não vira pedido, a tentativa fica pendente e o erro vai ao log (P-1124)', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { currency_id: 'USD' } })
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
    expect((await reload(tx.id)).status).toBe('pending')
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(error).toHaveBeenCalledWith({
      msg: 'Pagamento aprovado com valor diferente da transação: pedido não criado',
      paymentId: id,
      transactionID: tx.id,
    })
  })

  test('id da order em maiúsculas: a assinatura confere com o id em minúsculas (é como o MP assina), e a order é lida com o id como veio', async () => {
    const id = `ORDTST${nextId()}ABCDEF`
    const before = await stock(productID)
    const { tx } = await pending(id)
    try {
      const res = await notify(id)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ received: true, result: 'order-created' })
      expect((await payload.findByID({ collection: 'transactions', id: tx.id })).status).toBe(
        'succeeded',
      )
    } finally {
      // O pedido baixou o estoque que os testes seguintes contam.
      await payload.update({ collection: 'products', id: productID, data: { inventory: before } })
    }
  })

  test('id da order em maiúsculas com a assinatura feita sobre ele como veio → 401, nada lido (o MP nunca assina assim)', async () => {
    const id = `ORDTST${nextId()}ABCDEF`
    const { tx } = await pending(id)
    const res = await notify(id, { signedId: id })
    expect(res.status).toBe(401)
    expect(getCalls).toBe(0)
    expect((await payload.findByID({ collection: 'transactions', id: tx.id })).status).toBe(
      'pending',
    )
  })

  test('o corpo da notificação diz "processed", mas a order lida no MP está pendente → nada muda (a loja nunca confia no corpo)', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      mp: { status: 'pending', status_detail: 'waiting_transfer' },
    })
    const res = await notify(id, { data: { status: 'processed', status_detail: 'accredited' } })
    expect(res.status).toBe(200)
    expect(getCalls).toBe(1)
    expect((await payload.findByID({ collection: 'transactions', id: tx.id })).status).toBe(
      'pending',
    )
  })
})

describe('webhook do Mercado Pago: liquidação', () => {
  test('aprovado → 1 pedido com os itens da transação (a foto); o carrinho vira comprado; estoque baixado', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx, cart } = await pending(id, { quantity: 2 })
    // carrinho alterado depois do início: o pedido usa o retrato da transação
    await payload.update({
      collection: 'carts',
      id: cart.id,
      data: { items: [{ product: productID, quantity: 9 }] },
    })
    const res = await notify(id)
    expect(res.status).toBe(200)
    const after = await reload(tx.id)
    expect(after.status).toBe('succeeded')
    const orders = await ordersFor(tx.id)
    expect(orders.totalDocs).toBe(1)
    expect(orders.docs[0]).toMatchObject({
      status: 'processing',
      amount: 10000,
      currency: 'BRL',
      customerEmail: 'cliente@exemplo.com.br',
    })
    expect(
      orders.docs[0]!.items?.map((i) => ({ product: i.product, quantity: i.quantity })),
    ).toEqual([{ product: productID, quantity: 2 }])
    expect(orders.docs[0]!.stockIssue ?? null).toBeNull()
    expect(after.order).toBe(orders.docs[0]!.id)
    // D-0049: o carrinho inteiro vira comprado; a sobra (7) vai para um carrinho novo da conta
    // (tests/int/cart-consumption.int.spec.ts).
    const bought = await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })
    expect(bought.purchasedAt).toBeTruthy()
    expect(await stock(productID)).toBe(before! - 2)
  })

  test('o código do Pix criado sem ele chega (P-1106): grava o detalhe e o evento uma vez só, sem fechar nada, e o log diz em quantos segundos', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      pix: true,
      mp: { status: 'pending', status_detail: 'pending_waiting_transfer' },
    })
    // A criação respondeu "sendo gerado" (gravado assim na tentativa).
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { ...tx.mercadopago, statusDetail: 'in_process' } },
    })
    const events = async () =>
      (
        await payload.find({
          collection: 'paymentEvents',
          where: { transaction: { equals: tx.id } },
          depth: 0,
          sort: 'createdAt',
        })
      ).docs
    const before = (await events()).length
    const info = vi.spyOn(payload.logger, 'info')
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
    const after = await reload(tx.id)
    expect(after.status).toBe('pending')
    expect(after.mercadopago).toMatchObject({
      statusDetail: 'pending_waiting_transfer',
      paymentMethodId: 'pix',
      paymentId: id,
    })
    const recorded = await events()
    expect(recorded).toHaveLength(before + 1)
    expect(recorded.at(-1)).toMatchObject({
      source: 'webhook',
      status: 'pending',
      statusDetail: 'pending_waiting_transfer',
    })
    expect(info).toHaveBeenCalledWith({
      msg: 'Código Pix chegou',
      transactionID: tx.id,
      seconds: expect.any(Number),
    })
    // Repetido: nada novo.
    await notify(id)
    expect(await events()).toHaveLength(before + 1)
  })

  test('Pix com o código desde a criação: a leitura pendente não grava nada', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      pix: true,
      mp: { status: 'pending', status_detail: 'pending_waiting_transfer' },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { ...tx.mercadopago, statusDetail: 'pending_waiting_transfer' } },
    })
    const count = async () =>
      (
        await payload.count({
          collection: 'paymentEvents',
          where: { transaction: { equals: tx.id } },
        })
      ).totalDocs
    const before = await count()
    await notify(id)
    expect(await count()).toBe(before)
  })

  test('ainda sendo gerado na leitura: nada é gravado (o código não chegou)', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      pix: true,
      mp: { status: 'in_process', status_detail: 'in_process', awaiting_code: true },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { ...tx.mercadopago, statusDetail: 'in_process' } },
    })
    const count = async () =>
      (
        await payload.count({
          collection: 'paymentEvents',
          where: { transaction: { equals: tx.id } },
        })
      ).totalDocs
    const before = await count()
    const info = vi.spyOn(payload.logger, 'info')
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('in_process')
    expect(await count()).toBe(before)
    expect(info).not.toHaveBeenCalledWith(expect.objectContaining({ msg: 'Código Pix chegou' }))
  })

  test('mesmo webhook 2× ao mesmo tempo → 1 pedido e 1 baixa', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx } = await pending(id)
    const [a, b] = await Promise.all([notify(id), notify(id)])
    expect([a.status, b.status]).toEqual([200, 200])
    expect((await ordersFor(tx.id)).totalDocs).toBe(1)
    expect(await stock(productID)).toBe(before! - 1)
    // reentrega depois: continua 1
    await notify(id)
    expect((await ordersFor(tx.id)).totalDocs).toBe(1)
  })

  test('recusado → transação failed, sem pedido, estoque intacto', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx } = await pending(id, {
      mp: { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
    })
    expect((await notify(id)).status).toBe(200)
    expect((await reload(tx.id)).status).toBe('failed')
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(await stock(productID)).toBe(before)
  })

  test('Pix vencido (cancelled/expired) → transação expired, sem pedido', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { status: 'cancelled', status_detail: 'expired' } })
    await notify(id)
    expect((await reload(tx.id)).status).toBe('expired')
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
  })

  test('pendente (Pix aguardando) → nada muda', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      mp: { status: 'pending', status_detail: 'pending_waiting_transfer' },
    })
    expect((await notify(id)).status).toBe(200)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test('valor do MP diferente da transação → sem pedido, 200, log sem dados do pagador', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { transaction_amount: 1 } })
    const log = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(200)
    expect((await reload(tx.id)).status).toBe('pending')
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('cliente@exemplo.com.br')
  })

  /** Transação como o initiatePayment deixa quando o MP não respondeu: `pending`, com referência e sem `paymentId`. */
  async function unanswered() {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    return payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 5000,
        currency: 'BRL',
        cart: cart.id,
        items: [{ product: productID, quantity: 1 }],
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: { reference: crypto.randomUUID() },
      },
    })
  }

  test('initiate não recebeu a resposta do MP (transação pending sem paymentId) → webhook acha pela referência, grava o id e cria o pedido', async () => {
    const id = nextId()
    const before = await stock(productID)
    const tx = await unanswered()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'order-created' })
    const after = await reload(tx.id)
    expect(after.status).toBe('succeeded')
    expect(after.mercadopago?.paymentId).toBe(id)
    expect((await ordersFor(tx.id)).totalDocs).toBe(1)
    expect(await stock(productID)).toBe(before! - 1)
  })

  test('external_reference no formato antigo (id da transação) → ignorado, transação pendente intacta', async () => {
    const id = nextId()
    const tx = await unanswered()
    payments.set(id, {
      id,
      status: 'approved',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: String(tx.id),
    })
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
    const after = await reload(tx.id)
    expect(after.status).toBe('pending')
    expect(after.mercadopago?.paymentId ?? null).toBeNull()
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
  })

  test('referência certa e valor diferente → ignorado, nenhum paymentId gravado, log sem dados do pagador', async () => {
    const id = nextId()
    const tx = await unanswered()
    payments.set(id, {
      id,
      status: 'approved',
      transaction_amount: 1,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      ...PAYER_FROM_MP,
    })
    const log = vi.spyOn(payload.logger, 'error')
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
    const after = await reload(tx.id)
    expect(after.status).toBe('pending')
    expect(after.mercadopago?.paymentId ?? null).toBeNull()
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('cliente@exemplo.com.br')
  })

  test('outro webhook liquidou a transação enquanto este gravava o paymentId achado pela referência → nada desfeito, 1 pedido só', async () => {
    const id = nextId()
    const tx = await unanswered()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    const order = await payload.create({
      collection: 'orders',
      data: { amount: 5000, currency: 'BRL', status: 'processing', transactions: [tx.id] },
    })
    // Logo antes da gravação do paymentId, o outro webhook termina: pedido criado, transação succeeded.
    const updateOne = payload.db.updateOne.bind(payload.db)
    let raced = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const mp = (args.data as { mercadopago?: { paymentId?: unknown } }).mercadopago
      if (!raced && args.collection === 'transactions' && mp?.paymentId) {
        raced = true
        await updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { status: 'succeeded', order: order.id, mercadopago: { paymentId: id } },
          options: { atomic: true },
        })
      }
      return updateOne(args)
    })
    expect((await notify(id)).status).toBe(200)
    expect(raced).toBe(true)
    expect((await ordersFor(tx.id)).docs.map((o) => o.id)).toEqual([order.id])
    expect(await reload(tx.id)).toMatchObject({ status: 'succeeded', order: order.id })
  })

  test('initiate gravou o meio de pagamento depois de o webhook ler a transação → a liquidação não o apaga', async () => {
    const id = nextId()
    const { tx } = await pending(id)
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      const result = await find(args)
      if (args.collection === 'transactions' && JSON.stringify(args.where).includes('paymentId')) {
        await payload.db.updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { mercadopago: { paymentMethodId: 'master' } },
          options: { atomic: true },
        })
      }
      return result
    }) as never)
    const res = await notify(id)
    expect(await res.json()).toMatchObject({ result: 'order-created' })
    expect(await reload(tx.id)).toMatchObject({
      status: 'succeeded',
      mercadopago: { paymentId: id, paymentMethodId: 'master', statusDetail: 'accredited' },
    })
  })

  test('transação pending sem pedido, mas um pedido já aponta para ela → already-settled, nenhum pedido novo, transação corrigida', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx, cart } = await pending(id)
    const order = await payload.create({
      collection: 'orders',
      data: { amount: 5000, currency: 'BRL', status: 'processing', transactions: [tx.id] },
    })
    // O pedido nasceu com a compra do carrinho, numa transação só.
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    const res = await notify(id)
    expect(await res.json()).toMatchObject({ result: 'already-settled' })
    expect((await ordersFor(tx.id)).docs.map((o) => o.id)).toEqual([order.id])
    expect(await stock(productID)).toBe(before)
    expect(await reload(tx.id)).toMatchObject({ status: 'succeeded', order: order.id })
  })

  test('2 transações com o mesmo paymentId → nada muda, log de erro "duplicado"', async () => {
    // O banco não deixa mais (id único, P-1123): a defesa fica para um banco sem o índice
    // (a migração da etapa 16 o cria), e a busca devolve as duas como um banco assim faria.
    const id = nextId()
    const a = await pending(id)
    const b = await pending(nextId())
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<typeof find>[0]) => {
      const where = JSON.stringify(args.where ?? {})
      if (args.collection === 'transactions' && where.includes('"mercadopago.paymentId"')) {
        return find(args).then((r) => ({ ...r, docs: [a.tx, b.tx] }))
      }
      return find(args)
    }) as typeof find)
    const log = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(200)
    expect((await reload(a.tx.id)).status).toBe('pending')
    expect((await reload(b.tx.id)).status).toBe('pending')
    expect(JSON.stringify(log.mock.calls)).toContain('duplicado')
  })

  test('external_reference de outra transação → sem pedido', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { external_reference: crypto.randomUUID() } })
    await notify(id)
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test('pagamento desconhecido → 200, nada criado', async () => {
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      external_reference: '1',
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    expect((await notify(id)).status).toBe(200)
  })

  test('aprovado com a referência de uma tentativa que já tem outro pagamento → sem pedido, e o log de erro "aprovado sem pedido" só com o id do pagamento (a referência abre o estado e a confirmação da compra: fica fora)', async () => {
    const other = nextId()
    // Um recusado da mesma referência ficou com a tentativa.
    const { tx } = await pending(other, {
      status: 'failed',
      mp: { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
    })
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      ...PAYER_FROM_MP,
    })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
    expect(error.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
        paymentId: id,
      },
    ])
    expect(warn).not.toHaveBeenCalled()
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(await reload(tx.id)).toMatchObject({
      status: 'failed',
      mercadopago: { paymentId: other },
    })
  })

  // Lote de Minors do fechamento (07/12/2026, dinheiro): aprovado numa tentativa já fechada sem
  // cobrança (cancelada ou vencida) é dinheiro recebido sem pedido: vai ao log de erro.
  test.each(['cancelled', 'expired'] as const)(
    'aprovado numa tentativa já %s → sem pedido, e o log de erro "aprovado sem pedido" só com os ids',
    async (status) => {
      const id = nextId()
      const { tx } = await pending(id, { status })
      const error = vi.spyOn(payload.logger, 'error')
      const res = await notify(id)
      expect(res.status).toBe(200)
      // `ignored`, nunca `already-settled` (que quer dizer "tem pedido"): quem chama vê dinheiro
      // sem pedido e recusa com "estamos conferindo, não pague de novo".
      expect(await res.json()).toMatchObject({ result: 'ignored' })
      expect(error.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
          paymentId: id,
          transactionID: tx.id,
        },
      ])
      expect((await ordersFor(tx.id)).totalDocs).toBe(0)
      expect((await reload(tx.id)).status).toBe(status)
    },
  )

  test('webhook repetido e o banco falha ao reler a tentativa → o de sempre (já liquidada), com um aviso, nunca 500', async () => {
    const id = nextId()
    const { tx } = await pending(id, { product: await product(5) })
    expect((await notify(id)).status).toBe(200)
    vi.spyOn(payload, 'findByID').mockRejectedValueOnce(databaseError('57P01'))
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'already-settled' })
    expect(error).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Liquidação: falha ao reler a tentativa já tomada',
        transactionID: tx.id,
      }),
    )
  })

  test('cancelada no meio da liquidação e o banco falha ao reler → `ignored`: sem saber do pedido, nunca "já liquidada"', async () => {
    const id = nextId()
    const { tx } = await pending(id)
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && args.data.status === 'processing') {
        await updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { status: 'cancelled' },
        })
      }
      return updateOne(args)
    })
    vi.spyOn(payload, 'findByID').mockRejectedValueOnce(databaseError('57P01'))
    const res = await notify(id)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
  })

  test('aprovado de novo numa tentativa já paga (webhook repetido) → nada novo, nenhum erro', async () => {
    const id = nextId()
    // Produto próprio: o pedido gasta o estoque, que os outros testes contam.
    const { tx } = await pending(id, { product: await product(5) })
    expect((await notify(id)).status).toBe(200)
    const error = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(200)
    expect(error).not.toHaveBeenCalled()
    expect((await ordersFor(tx.id)).totalDocs).toBe(1)
  })

  test.each(['rejected', 'cancelled', 'pending', 'in_process', 'refunded'])(
    'pagamento %s sem transação → só o aviso "sem tentativa livre" com o id do pagamento, nenhum erro',
    async (status) => {
      const id = nextId()
      payments.set(id, {
        id,
        status,
        transaction_amount: 50,
        currency_id: 'BRL',
        external_reference: crypto.randomUUID(),
        ...PAYER_FROM_MP,
      })
      const error = vi.spyOn(payload.logger, 'error')
      const warn = vi.spyOn(payload.logger, 'warn')
      const res = await notify(id)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ result: 'ignored' })
      expect(warn.mock.calls.map(([entry]) => entry)).toEqual([
        { msg: 'Pagamento do Mercado Pago sem tentativa livre: ignorado', paymentId: id },
      ])
      expect(error).not.toHaveBeenCalled()
    },
  )

  test('order inexistente no MP (404, como a "Simular notificação" do painel) → 200 ignorado, sem reenvio', async () => {
    const res = await notify(nextId())
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ result: 'ignored' })
  })

  test('MP fora do ar ao consultar (5xx ou rede) → 500 (o MP reenvia depois)', async () => {
    const id = nextId()
    payments.set(id, Object.assign(new Error('internal_error'), { status: 500 }) as never)
    expect((await notify(id)).status).toBe(500)
  })

  test('falha ao consultar o MP: o log leva o id do pagamento, o nome e o código do erro, sem a mensagem', async () => {
    const id = nextId()
    const down = Object.assign(new Error('fetch failed: cliente@exemplo.com.br'), {
      cause: { code: 'ECONNRESET' },
    })
    payments.set(id, down as never)
    const log = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(500)
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao consultar a order no Mercado Pago',
        paymentId: id,
        errorName: 'Error',
        code: 'ECONNRESET',
      },
    ])
  })
})

describe('webhook do Mercado Pago: último item no estoque', () => {
  test('venda aprovada: a última versão do produto (a que o painel abre) recebe o estoque novo, e a vitrine e o catálogo se atualizam depois do commit (P-1401, P-1406)', async () => {
    const own = await product(6)
    const latest = async () =>
      (
        await payload.findVersions({
          collection: 'products',
          where: { and: [{ parent: { equals: own } }, { latest: { equals: true } }] },
          limit: 1,
          depth: 0,
        })
      ).docs[0]!.version as { inventory?: number; title?: string; gallery?: unknown[] }
    const id = nextId()
    await pending(id, { product: own, quantity: 2 })
    vi.mocked(revalidateTag).mockClear()
    const commits = vi.spyOn(payload.db, 'commitTransaction')
    expect((await notify(id)).status).toBe(200)
    const lastCommit = Math.max(...commits.mock.invocationCallOrder)
    commits.mockRestore()
    expect(await stock(own)).toBe(4)
    // Só a coluna do estoque muda na versão: o resto dela fica.
    expect(await latest()).toMatchObject({ inventory: 4, title: 'Guia de miçangas' })
    expect((await latest()).gallery).toHaveLength(1)
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['home-showcase', { expire: 0 }])
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['catalog', { expire: 0 }])
    expect(Math.min(...vi.mocked(revalidateTag).mock.invocationCallOrder)).toBeGreaterThan(
      lastCommit,
    )
  })

  test('venda sem estoque: nada baixa e a vitrine não é revalidada', async () => {
    const own = await product(0)
    const id = nextId()
    await pending(id, { product: own })
    vi.mocked(revalidateTag).mockClear()
    expect((await notify(id)).status).toBe(200)
    expect(await stock(own)).toBe(0)
    expect(vi.mocked(revalidateTag)).not.toHaveBeenCalled()
  })

  test('estoque acabou antes da aprovação → pedido "sem estoque — reembolsar", estoque nunca negativo', async () => {
    const lone = await product(1)
    const id = nextId()
    const { tx } = await pending(id, { product: lone, quantity: 1 })
    await payload.update({ collection: 'products', id: lone, data: { inventory: 0 } })
    await notify(id)
    const orders = await ordersFor(tx.id)
    expect(orders.totalDocs).toBe(1)
    expect(orders.docs[0]!.stockIssue).toBe('sem estoque — reembolsar')
    expect(await stock(lone)).toBe(0)
    expect((await reload(tx.id)).status).toBe('succeeded')
  })

  test('2 pagamentos disputando o último item ao mesmo tempo → 1 normal, 1 "sem estoque", estoque 0', async () => {
    const lone = await product(1)
    const [p1, p2] = [nextId(), nextId()]
    const a = await pending(p1, { product: lone })
    const b = await pending(p2, { product: lone })
    await Promise.all([notify(p1), notify(p2)])
    const issues = [
      (await ordersFor(a.tx.id)).docs[0]?.stockIssue ?? null,
      (await ordersFor(b.tx.id)).docs[0]?.stockIssue ?? null,
    ]
    expect(issues.sort()).toEqual([null, 'sem estoque — reembolsar'].sort())
    expect(await stock(lone)).toBe(0)
  })

  test('baixa do estoque sempre na ordem (coleção, id), seja qual for a ordem dos itens: sem deadlock entre webhooks', async () => {
    const first = await product(5)
    const second = await product(5)
    expect(first).toBeLessThan(second)
    const id = nextId()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        items: [
          { product: second, quantity: 1 },
          { product: first, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 10000,
        currency: 'BRL',
        cart: cart.id,
        items: [
          { product: second, quantity: 1 },
          { product: first, quantity: 1 },
        ],
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: { paymentId: id, reference: crypto.randomUUID() },
      },
    })
    payments.set(id, {
      id,
      status: 'approved',
      transaction_amount: 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    const updates = vi.spyOn(payload.db, 'updateOne')
    await notify(id)
    // Só a ordem dos ids baixados: a forma exata do `where` é detalhe de implementação.
    const stockOrder = updates.mock.calls
      .map(([args]) => args)
      .filter(
        (a) =>
          a.collection === 'products' &&
          (a.data as { inventory?: unknown }).inventory !== undefined,
      )
      .map((a) => JSON.stringify(a.where).match(/"id":\{"equals":(\d+)\}/)?.[1])
      .map(Number)
    expect(stockOrder).toEqual([first, second])
    expect(await stock(first)).toBe(4)
    expect(await stock(second)).toBe(4)
  })

  /** Uma compra de 1 variação (10 em estoque) de um produto com `inventory` próprio, ainda sem o aviso. */
  async function variantSale(inventory: number) {
    const stamp = `${Date.now()}-${inventory}`
    const own = await product(inventory)
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${stamp}`, label: 'Cor' },
    })
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label: 'Verde', value: `verde-${stamp}` },
    })
    await payload.update({
      collection: 'products',
      id: own,
      data: { enableVariants: true, variantTypes: [type.id] },
    })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: own,
        options: [option.id],
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        _status: 'published',
        ...shippingData(),
      },
    })
    const line = { product: own, variant: variant.id, quantity: 1 }
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [line], currency: 'BRL' },
    })
    const id = nextId()
    const { tx } = await pending(id, { product: own, cart })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: {
        items: [{ ...line, title: 'Guia', variantTitle: 'Cor: Verde', unitPrice: 5000 }],
      },
    })
    return { id, tx, own, variant }
  }

  test('variação que ainda existe → pedido normal, e baixa a variação, não o produto', async () => {
    const { id, tx, own, variant } = await variantSale(50)
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    expect((await ordersFor(tx.id)).docs[0]!.stockIssue ?? null).toBeNull()
    const after = await payload.findByID({ collection: 'variants', id: variant.id, depth: 0 })
    expect(after.inventory).toBe(9)
    expect(await stock(own)).toBe(50)
  })

  test.each([
    ['com estoque próprio gravado no produto', 50],
    ['sem estoque próprio no produto', 0],
  ])(
    'variação apagada de vez antes da aprovação (%s) → pedido "sem estoque — reembolsar", sem baixar o estoque do produto',
    async (_name, inventory) => {
      const { id, tx, own, variant } = await variantSale(inventory)
      await payload.delete({ collection: 'variants', id: variant.id })
      expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
      const [order] = (await ordersFor(tx.id)).docs
      expect(order!.stockIssue).toBe('sem estoque — reembolsar')
      expect(order!.items?.[0]?.variantTitle).toBe('Cor: Verde')
      expect(await stock(own)).toBe(inventory)
    },
  )

  test('pedido com 2 itens e só um sem estoque → nenhuma baixa parcial', async () => {
    const plenty = await product(5)
    const lone = await product(0)
    const id = nextId()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        items: [
          { product: plenty, quantity: 1 },
          { product: lone, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 10000,
        currency: 'BRL',
        cart: cart.id,
        items: [
          { product: plenty, quantity: 1 },
          { product: lone, quantity: 1 },
        ],
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: { paymentId: id, reference: crypto.randomUUID() },
      },
    })
    payments.set(id, {
      id,
      status: 'approved',
      transaction_amount: 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    await notify(id)
    expect((await ordersFor(tx.id)).docs[0]?.stockIssue).toBe('sem estoque — reembolsar')
    expect(await stock(plenty)).toBe(5)
    expect(await stock(lone)).toBe(0)
  })
})

const DOUBLE_CHARGE = 'Possível cobrança dupla: reembolsar'

describe('webhook do Mercado Pago: pagamento em dobro do mesmo carrinho', () => {
  test('(e) 2 webhooks aprovados de transações diferentes do mesmo carrinho → 2 pedidos, o 2º "pagamento em dobro — reembolsar", estoque baixado uma vez', async () => {
    const before = await stock(productID)
    const [p1, p2] = [nextId(), nextId()]
    const a = await pending(p1)
    const b = await pending(p2, { cart: a.cart })
    await notify(p1)
    await notify(p2)
    const first = (await ordersFor(a.tx.id)).docs
    const second = (await ordersFor(b.tx.id)).docs
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(1)
    expect(first[0]!.stockIssue ?? null).toBeNull()
    expect(second[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    expect(await stock(productID)).toBe(before! - 1)
    expect((await reload(b.tx.id)).status).toBe('succeeded')
  })

  // Pedido do dono (07/12/2026): o alerta leva os 2 pagamentos do MP e os 2 pedidos, para o
  // estorno; nunca a referência da tentativa (ela abre a tela da compra).
  test('o alerta "Possível cobrança dupla" leva os 2 números de pagamento e os 2 pedidos (sem a referência)', async () => {
    const [p1, p2] = [nextId(), nextId()]
    // produto próprio: o estoque do `productID` é contado pelos outros testes do arquivo
    const own = await product(1)
    const a = await pending(p1, { product: own })
    const b = await pending(p2, { cart: a.cart, product: own })
    await notify(p1)
    const error = vi.spyOn(payload.logger, 'error')
    await notify(p2)
    const first = (await ordersFor(a.tx.id)).docs[0]!
    const second = (await ordersFor(b.tx.id)).docs[0]!
    expect(error).toHaveBeenCalledWith({
      msg: DOUBLE_CHARGE,
      orderID: second.id,
      paymentId: p2,
      transactionID: b.tx.id,
      firstOrderID: first.id,
      firstPaymentId: p1,
    })
    expect(JSON.stringify(error.mock.calls)).not.toContain(b.tx.mercadopago!.reference!)
  })

  // Revisão (07/12/2026): o "primeiro" é a compra que vale, nunca outro pagamento em dobro.
  test('3 cobranças no mesmo carrinho, a mais antiga também em dobro → o alerta da 3ª aponta a compra que vale', async () => {
    const [pA, pB, pC] = [nextId(), nextId(), nextId()]
    const own = await product(1)
    const a = await pending(pA, { product: own, mp: { status: 'in_process' } })
    const b = await pending(pB, { cart: a.cart, product: own })
    await pending(pC, { cart: a.cart, product: own })
    await notify(pB)
    payments.set(pA, { ...payments.get(pA), status: 'approved' })
    await notify(pA)
    expect((await ordersFor(a.tx.id)).docs[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    const error = vi.spyOn(payload.logger, 'error')
    await notify(pC)
    const kept = (await ordersFor(b.tx.id)).docs[0]!
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: DOUBLE_CHARGE, firstOrderID: kept.id, firstPaymentId: pB }),
    )
  })

  // Revisão (07/12/2026): a busca só enriquece o alerta; falhar nela nunca desfaz o pedido pago.
  test('a busca da 1ª compra falha → o pedido em dobro nasce mesmo assim, e o alerta sai sem os dados dela', async () => {
    const [p1, p2] = [nextId(), nextId()]
    const own = await product(1)
    const a = await pending(p1, { product: own })
    const b = await pending(p2, { cart: a.cart, product: own })
    await notify(p1)
    // A falha de verdade, na conexão que a busca usar: na transação da liquidação, o erro do
    // Postgres a aborta inteira (como uma queda real); fora dela, só a busca falha.
    const db = payload.db as unknown as PostgresAdapter
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (args.collection === 'transactions' && JSON.stringify(args.where).includes('not_equals')) {
        const id = await args.req?.transactionID
        const conn = id === undefined ? db.drizzle : db.sessions[id]!.db
        await conn.execute(sql`select 1 / 0`)
      }
      return find(args)
    }) as never)
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    expect(await (await notify(p2)).json()).toMatchObject({ result: 'order-created' })
    const second = (await ordersFor(b.tx.id)).docs[0]!
    expect(second.stockIssue).toBe('pagamento em dobro — reembolsar')
    // a falha da busca fica à vista: o alerta sem a 1ª compra não parece dado faltando
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Cobrança dupla: falha ao buscar a 1ª compra do carrinho',
        transactionID: b.tx.id,
      }),
    )
    expect(error).toHaveBeenCalledWith({
      msg: DOUBLE_CHARGE,
      orderID: second.id,
      paymentId: p2,
      transactionID: b.tx.id,
    })
  })

  test('2 webhooks aprovados do mesmo carrinho ao mesmo tempo → só 1 baixa, um dos pedidos "pagamento em dobro"', async () => {
    const before = await stock(productID)
    const [p1, p2] = [nextId(), nextId()]
    const a = await pending(p1)
    const b = await pending(p2, { cart: a.cart })
    await Promise.all([notify(p1), notify(p2)])
    const issues = [
      (await ordersFor(a.tx.id)).docs[0]?.stockIssue ?? null,
      (await ordersFor(b.tx.id)).docs[0]?.stockIssue ?? null,
    ]
    expect(issues.sort()).toEqual([null, 'pagamento em dobro — reembolsar'].sort())
    expect(await stock(productID)).toBe(before! - 1)
  })

  test('carrinho apagado durante a liquidação → pedido normal (não é pagamento em dobro), estoque baixado', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx, cart } = await pending(id)
    // Apaga o carrinho na mesma transação do banco, logo antes de marcá-lo como comprado.
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'carts') {
        await payload.db.deleteOne({
          collection: 'carts',
          where: { id: { equals: cart.id } },
          req: args.req,
        })
      }
      return updateOne(args)
    })
    const res = await notify(id)
    expect(await res.json()).toMatchObject({ result: 'order-created' })
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]!.stockIssue ?? null).toBeNull()
    expect(await stock(productID)).toBe(before! - 1)
  })

  test('transação trocada de carrinho entre a leitura e a trava (defesa) → comprado é o carrinho da linha travada', async () => {
    const id = nextId()
    const { tx, cart } = await pending(id)
    const other = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    // Já gravado por outra conexão logo antes de o webhook travar a transação (status → processing).
    const updateOne = payload.db.updateOne.bind(payload.db)
    let moved = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const claiming =
        args.collection === 'transactions' &&
        (args.data as { status?: string }).status === 'processing'
      if (claiming && !moved) {
        moved = true
        await updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { cart: other.id },
          options: { atomic: true },
        })
      }
      return updateOne(args)
    })
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    expect(moved).toBe(true)
    const purchasedAt = async (cartID: number) =>
      (await payload.findByID({ collection: 'carts', id: cartID, depth: 0 })).purchasedAt ?? null
    expect(await purchasedAt(cart.id)).toBeNull()
    expect(await purchasedAt(other.id)).toBeTruthy()
  })

  test('(f) transação failed (tentativa fechada pela reconciliação) + webhook aprovado → pedido criado', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx } = await pending(id, { status: 'failed' })
    // Como a reconciliação deixa: MP não respondeu, sem paymentId; o webhook acha pela referência.
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { ...tx.mercadopago, paymentId: null } },
    })
    const res = await notify(id)
    expect(await res.json()).toMatchObject({ result: 'order-created' })
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]!.stockIssue ?? null).toBeNull()
    const after = await reload(tx.id)
    expect(after.status).toBe('succeeded')
    expect(after.mercadopago?.paymentId).toBe(id)
    expect(await stock(productID)).toBe(before! - 1)
  })
})

// Revisão do G10a-5: a tentativa fechada porque o MP não tinha nada dela depois de 2 min
// (`nao_encontrado_no_mp`) e o pagamento que aparece depois (a busca do MP atrasou: o risco
// aceito em 05/12/2026). Nunca vira "recusado" à toa, e o alerta deixa o caso à vista.
describe('pagamento que aparece depois de a tentativa ser fechada sem cobrança', () => {
  const LATE = 'Pagamento apareceu no Mercado Pago depois de a tentativa ser fechada sem cobrança'
  async function closedAsNotFound(mp: Partial<PaymentResponse>) {
    const id = nextId()
    const { tx } = await pending(id, { status: 'failed' })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: {
        mercadopago: { ...tx.mercadopago, paymentId: null, statusDetail: 'nao_encontrado_no_mp' },
      },
    })
    payments.set(id, { ...payments.get(id), ...mp })
    return { id, tx }
  }

  test('em análise → a tentativa volta a `pending` com o id e o detalhe do MP (a tela mostra "em análise", nunca "recusado"), e o alerta', async () => {
    const { id, tx } = await closedAsNotFound({
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(200)
    expect(await reload(tx.id)).toMatchObject({
      status: 'pending',
      mercadopago: { paymentId: id, statusDetail: 'pending_review_manual' },
    })
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
  })

  test('aprovado → o pedido nasce, e o alerta', async () => {
    const { id, tx } = await closedAsNotFound({})
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
  })

  test('recusado → segue fechada, com o detalhe real (aí sim, recusa), e o alerta', async () => {
    const { id, tx } = await closedAsNotFound({
      status: 'rejected',
      status_detail: 'rejected_by_issuer',
    })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    expect(await reload(tx.id)).toMatchObject({
      status: 'failed',
      mercadopago: { paymentId: id, statusDetail: 'rejected_by_issuer' },
    })
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
  })

  test('Pix vencido que aparece depois → fica fechada como vencida (a tela diz "vencido", não "recusado"), e o alerta', async () => {
    const { id, tx } = await closedAsNotFound({ status: 'cancelled', status_detail: 'expired' })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    expect(await reload(tx.id)).toMatchObject({
      status: 'expired',
      mercadopago: { paymentId: id, statusDetail: 'expired' },
    })
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
  })

  // A corrida: a consulta do estado fecha a tentativa (sem nada no MP) entre a leitura do
  // webhook e a gravação dele. A troca vê o fechamento e reabre mesmo assim.
  test('fechada no meio do webhook (entre a leitura e a gravação) → reabre do mesmo jeito, e o alerta', async () => {
    const id = nextId()
    const { tx } = await pending(id)
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { mercadopago: { ...tx.mercadopago, paymentId: null } },
    })
    payments.set(id, {
      ...payments.get(id),
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    const find = payload.find.bind(payload)
    let closedInTheMiddle = false
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      const result = await find(args)
      if (
        !closedInTheMiddle &&
        args.collection === 'transactions' &&
        result.docs.some((d) => d.id === tx.id)
      ) {
        closedInTheMiddle = true
        await payload.db.updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { status: 'failed', mercadopago: { statusDetail: 'nao_encontrado_no_mp' } },
        })
      }
      return result
    }) as never)
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    expect(closedInTheMiddle).toBe(true)
    expect(await reload(tx.id)).toMatchObject({
      status: 'pending',
      mercadopago: { paymentId: id, statusDetail: 'pending_review_manual' },
    })
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
  })

  // Pedido do dono (07/12/2026): a reabertura aprovada com o carrinho já pago por outra
  // tentativa → o pedido nasce marcado e o alerta leva os 2 pagamentos e os 2 pedidos.
  test('aprovado com o carrinho já pago por outra tentativa → pedido "pagamento em dobro", o alerta da reabertura e o de cobrança dupla com os 2 pagamentos e os 2 pedidos', async () => {
    // Como na vida: a tentativa fechada sem nada no MP é a mais antiga (o cartão sem resposta);
    // depois o cliente paga outra do mesmo carrinho (o Pix), e só então o 1º pagamento aparece.
    const { id, tx } = await closedAsNotFound({})
    const paidId = nextId()
    const { cart } = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 1 })
    // produto próprio: o estoque do `productID` é contado pelos outros testes do arquivo
    const paid = await pending(paidId, { cart: cart as Cart, product: await product(1) })
    await notify(paidId)
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    const first = (await ordersFor(paid.tx.id)).docs[0]!
    const late = (await ordersFor(tx.id)).docs[0]!
    expect(late.stockIssue).toBe('pagamento em dobro — reembolsar')
    expect(error).toHaveBeenCalledWith({ msg: LATE, transactionID: tx.id, paymentId: id })
    expect(error).toHaveBeenCalledWith({
      msg: DOUBLE_CHARGE,
      orderID: late.id,
      paymentId: id,
      transactionID: tx.id,
      firstOrderID: first.id,
      firstPaymentId: paidId,
    })
  })

  test('a tentativa fechada por uma recusa de verdade não reabre (só a fechada sem nada no MP)', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'failed' })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: {
        mercadopago: { ...tx.mercadopago, paymentId: null, statusDetail: 'rejected_by_issuer' },
      },
    })
    payments.set(id, {
      ...payments.get(id),
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    await notify(id)
    expect((await reload(tx.id)).status).toBe('failed')
  })
})

describe('retrato do item: nome e preço da compra', () => {
  test('pedido guarda nome e preço unitário da compra: renomear o produto e mudar o preço depois não muda o pedido', async () => {
    const id = nextId()
    const own = await product(5)
    const { tx } = await pending(id, { product: own, quantity: 2 })
    expect((await notify(id)).status).toBe(200)
    await payload.update({
      collection: 'products',
      id: own,
      data: { title: 'Guia de miçangas (nova edição)', priceInBRL: 9900 },
    })
    const snapshot = [{ product: own, quantity: 2, title: 'Guia de miçangas', unitPrice: 5000 }]
    const pick = (items: Transaction['items']) =>
      items?.map((i) => ({
        product: i.product,
        quantity: i.quantity,
        title: i.title,
        unitPrice: i.unitPrice,
      }))
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(pick(orders[0]!.items)).toEqual(snapshot)
    expect(pick((await reload(tx.id)).items)).toEqual(snapshot)
  })

  test('o pedido copia o nome da variação da compra (decisão 4 da parte 5)', async () => {
    const id = nextId()
    const own = await product(5)
    const { tx } = await pending(id, { product: own })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: {
        items: [
          {
            product: own,
            quantity: 1,
            title: 'Guia de miçangas',
            variantTitle: 'Cor: Branca',
            unitPrice: 5000,
          },
        ],
      },
    })
    expect((await notify(id)).status).toBe(200)
    const [order] = (await ordersFor(tx.id)).docs
    expect(order!.items?.map((i) => i.variantTitle)).toEqual(['Cor: Branca'])
    expect(order!.code).toMatch(/^[2-9A-HJKMNP-Z]{3}-[2-9A-HJKMNP-Z]{4}$/)
  })

  test('preço unitário fora de centavos inteiros positivos → recusado', async () => {
    for (const unitPrice of [12.5, 0, -100]) {
      await expect(
        payload.create({
          collection: 'transactions',
          data: {
            customerEmail: 'cliente@exemplo.com.br',
            amount: 5000,
            currency: 'BRL',
            items: [{ product: productID, quantity: 1, title: 'Guia de miçangas', unitPrice }],
            paymentMethod: 'mercadopago',
            status: 'pending',
          },
        }),
      ).rejects.toThrow(/Preço unitário na compra/)
    }
  })

  test('withItemSnapshot sem o array items (o plugin mudou) → erro claro', () => {
    expect(() => withItemSnapshot([{ name: 'status', type: 'text' }])).toThrow(/items/)
  })
})

describe('endereço, frete e contato do checkout', () => {
  /** Grava na transação o que o initiatePayment grava (src/lib/checkout/contract.ts). */
  const withCheckout = (txID: number) =>
    payload.update({ collection: 'transactions', id: txID, data: storedCheckoutData() })

  test('webhook aprovado copia delivery, shipping e contact (com o CPF do comprador) para o pedido', async () => {
    const id = nextId()
    const { tx } = await pending(id)
    await withCheckout(tx.id)
    expect((await notify(id)).status).toBe(200)
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]).toMatchObject(storedCheckoutData())
    expect(orders[0]!.contact?.cpf).toBe(BUYER_CPF)
  })

  test('pedido de "pagamento em dobro" também recebe a cópia', async () => {
    const [p1, p2] = [nextId(), nextId()]
    const a = await pending(p1)
    const b = await pending(p2, { cart: a.cart })
    await withCheckout(b.tx.id)
    await notify(p1)
    await notify(p2)
    const second = (await ordersFor(b.tx.id)).docs
    expect(second).toHaveLength(1)
    expect(second[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    expect(second[0]).toMatchObject(storedCheckoutData())
  })

  test('pedido "sem estoque" também recebe a cópia (a loja precisa do contato para reembolsar)', async () => {
    const lone = await product(1)
    const id = nextId()
    const { tx } = await pending(id, { product: lone, quantity: 1 })
    await withCheckout(tx.id)
    await payload.update({ collection: 'products', id: lone, data: { inventory: 0 } })
    expect((await notify(id)).status).toBe(200)
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]!.stockIssue).toBe('sem estoque — reembolsar')
    expect(orders[0]).toMatchObject(storedCheckoutData())
    expect(orders[0]!.contact?.cpf).toBe(BUYER_CPF)
  })
})

describe('pago um pagamento do carrinho, os outros Pix abertos dele são cancelados no MP (P-1127, P-1414)', () => {
  /** Falha da fila na última rodada (a fila tenta de novo a tarefa que falhou). */
  let queueError: unknown
  beforeEach(async () => {
    queueError = undefined
    await clearPaymentJobs(payload)
    kick.mockClear()
  })
  /** A tarefa falhou e volta para a fila: a fila tenta de novo. */
  const RETRY = expect.objectContaining({
    message: expect.stringMatching(/^Outros Pix do carrinho: 1 falha\(s\)/),
  })
  /** O aviso e, depois, a fila: os outros Pix são cancelados por ela, não pelo webhook. */
  async function notifyThenQueue(id: string) {
    const res = await notify(id)
    await runOtherPixJobs(payload, gateway).catch((error: unknown) => {
      queueError = error
    })
    return res
  }

  test('o webhook só enfileira: responde sem cancelar, e a tarefa leva o carrinho e a tentativa paga', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    expect(await (await notify(a)).json()).toEqual({ received: true, result: 'order-created' })
    expect(cancelled).toEqual([])
    expect((await reload(txB.id)).status).toBe('pending')
    expect(await queuedOtherPix(payload)).toEqual([{ cart: cart.id, paid: txA.id }])
    await runOtherPixJobs(payload, gateway)
    expect(cancelled).toEqual([b])
  })

  test('a liquidação desfeita não deixa tarefa na fila (ela entra na mesma transação do pedido)', async () => {
    const a = nextId()
    const { cart } = await pending(a, { pix: true })
    await pending(nextId(), { pix: true, cart, mp: PIX_PENDING })
    vi.spyOn(payload.db, 'commitTransaction').mockRejectedValueOnce(databaseError('08006'))
    expect((await notify(a)).status).toBe(500)
    expect(await queuedOtherPix(payload)).toEqual([])
  })
  const PIX_PENDING = { status: 'pending', status_detail: 'pending_waiting_transfer' }

  test('o webhook adianta a fila depois da resposta só quando cria o pedido', async () => {
    const a = nextId()
    const { cart } = await pending(a, { pix: true })
    await pending(nextId(), { pix: true, cart, mp: PIX_PENDING })
    await notify(a)
    expect(kick).toHaveBeenCalledTimes(1)
    expect(kick).toHaveBeenCalledWith(payload)
    // Repetido (já liquidado): nada novo para a fila.
    await notify(a)
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('o webhook aprova o Pix A: o Pix B do mesmo carrinho é cancelado no MP e fecha cancelado', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    const res = await notifyThenQueue(a)
    expect(await res.json()).toEqual({ received: true, result: 'order-created' })
    expect(cancelled).toEqual([b])
    expect((await reload(txA.id)).status).toBe('succeeded')
    expect((await reload(txB.id)).status).toBe('cancelled')
    expect(queueError).toBeUndefined()
  })

  test('cartão aprovado também cancela o Pix aberto do carrinho', async () => {
    const card = nextId()
    const pix = nextId()
    const { cart } = await pending(card)
    const { tx: txPix } = await pending(pix, { pix: true, cart, mp: PIX_PENDING })
    await notifyThenQueue(card)
    expect(cancelled).toEqual([pix])
    expect((await reload(txPix.id)).status).toBe('cancelled')
  })

  test('só o carrinho pago: o Pix de outro carrinho e o cartão pendente do mesmo ficam', async () => {
    const a = nextId()
    const other = nextId()
    const card = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txOther } = await pending(other, { pix: true, mp: PIX_PENDING })
    const { tx: txCard } = await pending(card, { cart, mp: { status: 'in_process' } })
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
    expect((await reload(txOther.id)).status).toBe('pending')
    expect((await reload(txCard.id)).status).toBe('pending')
  })

  test('o cancelamento falha e a nova leitura também: o pedido fica, o webhook responde 200 e o alerta vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    // A 1ª leitura acha o Pix pendente; o cancelamento e a releitura falham.
    cancelPaid = async () => {
      payments.set(b, Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }) as never)
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notifyThenQueue(a)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true, result: 'order-created' })
    expect((await reload(txA.id)).status).toBe('succeeded')
    expect((await reload(txB.id)).status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: txB.id,
    })
    expect(queueError).toEqual(RETRY)
  })

  test('o cancelamento responde numa situação que a loja não conhece: a fila tenta de novo', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    cancelPaid = async (id) => ({ ...payments.get(id), status: 'novo_status' }) as never
    await notifyThenQueue(a)
    expect((await reload(txB.id)).status).toBe('pending')
    expect(queueError).toEqual(RETRY)
  })

  // P-1157 (item 3.4 da auditoria): a fila repete a tarefa até 5 vezes; o alerta (nível erro)
  // só na última. Nas do meio, o mesmo registro em nível aviso.
  test('numa tentativa do meio da fila, o Pix que segue pagável vai ao log como aviso, não como alerta', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    cancelPaid = async () => {
      payments.set(b, Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }) as never)
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    await notify(a)
    const [input] = await queuedOtherPix(payload)
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const req = tryRequest(await createLocalReq({}, payload), { retried: true })
    await expect(runOtherPix(req, gateway(), input!)).rejects.toEqual(RETRY)
    const alert = {
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: txB.id,
    }
    expect(warn).toHaveBeenCalledWith(alert)
    expect(error).not.toHaveBeenCalledWith(alert)
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Falha ao cancelar o outro Pix do carrinho comprado' }),
    )
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Falha ao cancelar o Pix anterior no Mercado Pago' }),
    )
    // A última tentativa (ou fora da fila): nível erro. A leitura do Pix B agora falha (o MP
    // falso ficou com o erro): o erro da tarefa vai ao log como erro.
    error.mockClear()
    warn.mockClear()
    const last = tryRequest(await createLocalReq({}, payload), { retried: false })
    await expect(runOtherPix(last, gateway(), input!)).rejects.toEqual(RETRY)
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao cancelar o outro Pix do carrinho comprado',
        transactionID: txB.id,
      }),
    )
    expect(warn).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Falha ao cancelar o outro Pix do carrinho comprado' }),
    )
  })

  test('o banco falha ao buscar os outros Pix: o pedido fica, 200 e o erro vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    await pending(b, { pix: true, cart, mp: PIX_PENDING })
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<typeof find>[0]) =>
      args.collection === 'transactions' && JSON.stringify(args.where).includes('"cart"')
        ? Promise.reject(databaseError('08006'))
        : find(args)) as typeof find)
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notifyThenQueue(a)
    expect(await res.json()).toEqual({ received: true, result: 'order-created' })
    expect((await reload(txA.id)).status).toBe('succeeded')
    expect(cancelled).toEqual([])
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao buscar os outros Pix do carrinho comprado',
        transactionID: txA.id,
      }),
    )
    expect(queueError).toEqual(RETRY)
  })

  test('o banco falha ao gravar o cancelamento do Pix B: o pedido fica, 200 e o erro vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    const create = payload.create.bind(payload)
    vi.spyOn(payload, 'create').mockImplementation(((args: Parameters<typeof create>[0]) =>
      args.collection === 'paymentEvents' &&
      (args.data as { transaction?: number }).transaction === txB.id
        ? Promise.reject(databaseError('08006'))
        : create(args)) as typeof create)
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notifyThenQueue(a)
    expect(await res.json()).toEqual({ received: true, result: 'order-created' })
    expect((await reload(txA.id)).status).toBe('succeeded')
    expect(cancelled).toEqual([b])
    expect((await reload(txB.id)).status).toBe('pending')
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao cancelar o outro Pix do carrinho comprado',
        transactionID: txB.id,
      }),
    )
    expect(queueError).toEqual(RETRY)
  })

  test('o Pix B foi pago no instante do cancelamento: vira o pedido "pagamento em dobro"', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: PIX_PENDING })
    cancelPaid = async () => {
      payments.set(b, { ...payments.get(b), status: 'approved', status_detail: 'accredited' })
      throw Object.assign(new Error('order já paga'), { status: 409 })
    }
    await notifyThenQueue(a)
    expect((await reload(txB.id)).status).toBe('succeeded')
    const [order] = (await ordersFor(txB.id)).docs
    expect(order?.stockIssue).toBe('pagamento em dobro — reembolsar')
  })

  test('o pagamento em dobro achado pela fila não enfileira outra varredura do mesmo carrinho', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    await pending(b, { pix: true, cart })
    await notify(a)
    expect(await runOtherPixJobs(payload, gateway)).toEqual([{ cart: cart.id, paid: txA.id }])
    expect(await queuedOtherPix(payload)).toEqual([])
  })

  test('o Pix B está em análise no MP: não é cancelado, fica aberto e o alerta vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, {
      pix: true,
      cart,
      mp: { status: 'in_process', status_detail: 'in_review' },
    })
    const error = vi.spyOn(payload.logger, 'error')
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
    expect((await reload(txB.id)).status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: outro Pix do carrinho comprado está em análise no Mercado Pago: pode ser aprovado',
      transactionID: txB.id,
    })
    // Em análise não é falha da tarefa: a conferência periódica acompanha (Parte 2.6).
    expect(queueError).toBeUndefined()
  })

  /** O Pix criado sem código ainda (`processing`/`in_process`), como a tradução o entrega (P-1106). */
  const GENERATING = {
    status: 'in_process',
    status_detail: 'in_process',
    awaiting_code: true as const,
  }

  test('o Pix B ainda está sendo gerado (sem código): nada de cancelar nem de alerta falso; a fila volta a ele em 30 s e, com o código pronto, o cancela (P-1106)', async () => {
    const a = nextId()
    const b = nextId()
    const { cart, tx: txA } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart, mp: GENERATING })
    const error = vi.spyOn(payload.logger, 'error')
    const before = Date.now()
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
    expect((await reload(txB.id)).status).toBe('pending')
    // Nenhum alerta sobre o Pix B (o de estoque do pedido A, se vier, é de outro assunto).
    const aboutB = expect.objectContaining({ transactionID: txB.id })
    expect(error).not.toHaveBeenCalledWith(aboutB)
    expect(queueError).toBeUndefined()
    const later = await laterOtherPix(payload)
    expect(later).toEqual([{ cart: cart.id, paid: txA.id, waitUntil: expect.any(String) }])
    const wait = Date.parse(later[0]!.waitUntil) - before
    expect(wait).toBeGreaterThanOrEqual(30_000)
    expect(wait).toBeLessThan(40_000)
    // Ainda sem código na volta: marca de novo, sem alerta.
    await dueOtherPixJobs(payload)
    await runOtherPixJobs(payload, gateway)
    expect(cancelled).toEqual([])
    expect(await laterOtherPix(payload)).toHaveLength(1)
    // O código chegou: a próxima volta o cancela, e a fila para.
    payments.set(b, { ...payments.get(b), ...PIX_PENDING, awaiting_code: undefined })
    await dueOtherPixJobs(payload)
    await runOtherPixJobs(payload, gateway)
    expect(cancelled).toEqual([b])
    expect((await reload(txB.id)).status).toBe('cancelled')
    expect(await queuedOtherPix(payload)).toEqual([])
    expect(error).not.toHaveBeenCalledWith(aboutB)
  })

  test.each([
    ['sem a validade na leitura (conta da criação da tentativa)', {}],
    [
      'com a validade na leitura',
      { date_of_expiration: new Date(Date.now() - 3 * 60_000).toISOString() },
    ],
  ])(
    'o Pix B segue sem código depois da validade (%s): a fila para, com o aviso no log (a conferência o fecha)',
    async (_, read) => {
      const a = nextId()
      const b = nextId()
      const { cart } = await pending(a, { pix: true })
      const { tx: txB } = await pending(b, { pix: true, cart, mp: { ...GENERATING, ...read } })
      // Criada há 63 min: 60 de validade e os 2 de folga já passaram.
      await payload.update({
        collection: 'transactions',
        id: txB.id,
        data: { createdAt: new Date(Date.now() - 63 * 60_000).toISOString() },
      })
      try {
        const warn = vi.spyOn(payload.logger, 'warn')
        const error = vi.spyOn(payload.logger, 'error')
        await notifyThenQueue(a)
        expect(cancelled).toEqual([])
        expect(await laterOtherPix(payload)).toEqual([])
        expect(queueError).toBeUndefined()
        expect(error).not.toHaveBeenCalledWith(expect.objectContaining({ transactionID: txB.id }))
        expect(warn).toHaveBeenCalledWith({
          msg: 'Pix sem código passou da validade: ninguém o paga',
          transactionID: txB.id,
        })
      } finally {
        // Com a data de antes do início do arquivo, a limpeza do fim não a acharia.
        await payload.update({
          collection: 'transactions',
          id: txB.id,
          data: { createdAt: new Date().toISOString() },
        })
      }
    },
  )

  test('a tarefa só de um Pix (`only`, do checkout que mudou): cancela ele e deixa o Pix novo do carrinho', async () => {
    const b = nextId()
    const c = nextId()
    const { tx: txB, cart } = await pending(b, { pix: true, mp: PIX_PENDING })
    const { tx: txC } = await pending(c, { pix: true, cart, mp: PIX_PENDING })
    // Como o `pix-aberto` enfileira: com a marca de descartado, que a tarefa confere.
    await queueDiscardedPix(payload, cart.id, txB.id)
    await runOtherPixJobs(payload, gateway)
    expect(cancelled).toEqual([b])
    expect((await reload(txB.id)).status).toBe('cancelled')
    expect((await reload(txC.id)).status).toBe('pending')
  })

  test('o Pix B sendo gerado e o Pix C falha na leitura: a fila tenta de novo pela falha (o B volta junto)', async () => {
    const a = nextId()
    const b = nextId()
    const c = nextId()
    const { cart } = await pending(a, { pix: true })
    await pending(b, { pix: true, cart, mp: GENERATING })
    await pending(c, { pix: true, cart })
    payments.set(c, Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }) as never)
    await notifyThenQueue(a)
    expect(queueError).toEqual(RETRY)
    expect(await laterOtherPix(payload)).toEqual([])
  })

  test('o Pix B já estava pago na leitura: vira o pedido em dobro sem pedir cancelamento', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart })
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
    expect((await ordersFor(txB.id)).docs[0]?.stockIssue).toBe('pagamento em dobro — reembolsar')
  })

  test('o pagamento do Pix B aponta para outra transação: nada é cancelado e o erro vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, {
      pix: true,
      cart,
      mp: { ...PIX_PENDING, external_reference: crypto.randomUUID() },
    })
    const error = vi.spyOn(payload.logger, 'error')
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
    expect((await reload(txB.id)).status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'Outro Pix do carrinho comprado não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: txB.id,
      paymentId: b,
    })
  })

  test('a leitura do Pix B falha: nada é cancelado, o pedido fica e o erro vai ao log', async () => {
    const a = nextId()
    const b = nextId()
    const { tx: txA, cart } = await pending(a, { pix: true })
    const { tx: txB } = await pending(b, { pix: true, cart })
    payments.set(b, Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }) as never)
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notifyThenQueue(a)).json()).toEqual({
      received: true,
      result: 'order-created',
    })
    expect((await reload(txA.id)).status).toBe('succeeded')
    expect(cancelled).toEqual([])
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao cancelar o outro Pix do carrinho comprado',
        transactionID: txB.id,
      }),
    )
    expect(queueError).toEqual(RETRY)
  })

  test('webhook repetido do pagamento já liquidado: nada é cancelado de novo', async () => {
    const a = nextId()
    const { cart } = await pending(a, { pix: true })
    await notifyThenQueue(a)
    const b = nextId()
    await pending(b, { pix: true, cart, mp: PIX_PENDING })
    await notifyThenQueue(a)
    expect(cancelled).toEqual([])
  })
})

test('sem o cliente do Mercado Pago (sem o token): 500 "Tente de novo." e o erro no log', async () => {
  const broken = mercadoPagoAdapter({
    gateway: () => {
      throw Object.assign(new Error('sem token'), { status: 503 })
    },
  }).endpoints!.find((e) => e.path === '/webhooks')!.handler
  const error = vi.spyOn(payload.logger, 'error')
  const res = await broken(await webhookRequest(payload, nextId(), { secret: SECRET }))
  expect(res.status).toBe(500)
  expect(error).toHaveBeenCalledWith(
    expect.objectContaining({ msg: 'Falha ao consultar a order no Mercado Pago' }),
  )
})

describe('estorno, estorno parcial e contestação (P-1122, P-1505, D-0038)', () => {
  const ISSUE_WITHOUT_ORDER_TEXT =
    'ALERTA: pagamento estornado ou contestado sem pedido no Mercado Pago: conferir'
  /** Eventos do histórico da tentativa, do mais velho ao mais novo. */
  const eventsOf = async (txID: number) =>
    (
      await payload.find({
        collection: 'paymentEvents',
        where: { transaction: { equals: txID } },
        sort: 'createdAt',
        depth: 0,
        limit: 50,
      })
    ).docs
  /** Pagamento aprovado e liquidado (pedido criado), pronto para o MP mudá-lo depois. */
  async function paidOrder() {
    const id = nextId()
    const { tx } = await pending(id)
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    const [order] = (await ordersFor(tx.id)).docs
    return { id, tx, order: order! }
  }
  const change = (id: string, mp: Partial<PaymentResponse>) =>
    payments.set(id, { ...payments.get(id), ...mp })
  const orderIssue = async (orderID: number) =>
    (await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })).paymentIssue

  test.each([
    ['estornado', { status: 'refunded', status_detail: 'refunded' }],
    [
      'estorno parcial',
      { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    ],
    ['contestado', { status: 'charged_back', status_detail: 'in_process' }],
  ] as const)(
    'pedido pago e depois %s no MP: marca no pedido, evento no histórico e alerta no log; a tentativa segue paga',
    async (issue, mp) => {
      const { id, tx, order } = await paidOrder()
      const before = (await eventsOf(tx.id)).length
      change(id, mp)
      const error = vi.spyOn(payload.logger, 'error')
      const res = await notify(id)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ received: true, result: 'issue-marked' })
      expect(await orderIssue(order.id)).toBe(issue)
      const after = await reload(tx.id)
      expect(after.status).toBe('succeeded')
      expect(after.mercadopago?.statusDetail).toBe(mp.status_detail)
      const events = await eventsOf(tx.id)
      expect(events).toHaveLength(before + 1)
      expect(events.at(-1)).toMatchObject({ mpStatus: mp.status, statusDetail: mp.status_detail })
      expect(error).toHaveBeenCalledWith({
        msg: 'ALERTA: pagamento com problema no Mercado Pago (estorno ou contestação): conferir o pedido',
        transactionID: tx.id,
        orderID: order.id,
        issue,
      })
      expect(JSON.stringify(error.mock.calls)).not.toContain('cliente@exemplo.com.br')
      // A estoque não volta sozinho: quem decide é o dono (o produto pode não ter voltado).
    },
  )

  test('o mesmo aviso repetido: nada muda de novo, nenhum evento a mais', async () => {
    const { id, tx } = await paidOrder()
    change(id, { status: 'refunded', status_detail: 'refunded' })
    await notify(id)
    const before = (await eventsOf(tx.id)).length
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'already-settled' })
    expect(await eventsOf(tx.id)).toHaveLength(before)
  })

  test('estorno parcial e depois o total: a marca passa a "estornado"', async () => {
    const { id, order } = await paidOrder()
    change(id, {
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
    })
    await notify(id)
    expect(await orderIssue(order.id)).toBe('estorno parcial')
    change(id, { status: 'refunded', status_detail: 'refunded', partially_refunded: undefined })
    await notify(id)
    expect(await orderIssue(order.id)).toBe('estornado')
    // Uma leitura velha do estorno parcial que chega depois não desfaz o "estornado".
    change(id, {
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
    })
    await notify(id)
    expect(await orderIssue(order.id)).toBe('estornado')
  })

  describe('a marca que vence e o registro da troca (C4)', () => {
    const REFUNDED = {
      status: 'refunded',
      status_detail: 'refunded',
      partially_refunded: undefined,
    }
    const PARTIAL = {
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
    }
    const DISPUTED = {
      status: 'charged_back',
      status_detail: 'in_process',
      partially_refunded: undefined,
    }

    test.each([
      ['estornado', 'contestado', REFUNDED, DISPUTED],
      ['estornado', 'estorno parcial', REFUNDED, PARTIAL],
      ['contestado', 'estorno parcial', DISPUTED, PARTIAL],
    ] as const)('%s não vira %s: a marca mais forte fica', async (strong, _weak, first, then) => {
      const { id, order } = await paidOrder()
      change(id, first)
      await notify(id)
      expect(await orderIssue(order.id)).toBe(strong)
      change(id, then)
      await notify(id)
      expect(await orderIssue(order.id)).toBe(strong)
    })

    test('estorno parcial depois da contestação: a marca fica, e o estorno é guardado e avisado', async () => {
      const { id, tx, order } = await paidOrder()
      change(id, DISPUTED)
      await notify(id)
      const alerts = (await queuedOwnerAlerts(payload)).length
      change(id, PARTIAL)
      await notify(id)
      expect(await orderIssue(order.id)).toBe('contestado')
      expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('partially_refunded')
      expect((await queuedOwnerAlerts(payload)).slice(alerts)).toMatchObject([
        { kind: 'estorno-parcial', order: order.id, transaction: tx.id },
      ])
    })

    test('a marca mais forte gravada no meio (outra leitura): a mais fraca não a troca', async () => {
      const { id, order } = await paidOrder()
      change(id, REFUNDED)
      await notify(id)
      // Esta leitura viu o pedido antes da outra gravar o estorno.
      const findOne = payload.db.findOne.bind(payload.db)
      vi.spyOn(payload.db, 'findOne').mockImplementationOnce(async (args) =>
        args.collection === 'orders'
          ? ({ ...((await findOne(args)) as object), paymentIssue: null } as never)
          : findOne(args),
      )
      change(id, DISPUTED)
      await notify(id)
      expect(await orderIssue(order.id)).toBe('estornado')
    })

    test('a mais forte troca a mais fraca, e a troca fica no histórico da tentativa', async () => {
      const { id, tx, order } = await paidOrder()
      change(id, PARTIAL)
      await notify(id)
      change(id, DISPUTED)
      await notify(id)
      expect(await orderIssue(order.id)).toBe('contestado')
      const marks = (await eventsOf(tx.id)).filter((e) => e.changes === 'order.paymentIssue')
      expect(marks).toHaveLength(1)
      expect(marks[0]).toMatchObject({ mpStatus: 'charged_back', statusDetail: 'in_process' })
    })

    test('a leitura do Mercado Pago mais velha que a gravada não grava nem avisa', async () => {
      const { id, tx, order } = await paidOrder()
      change(id, {
        ...DISPUTED,
        status_detail: 'settled',
        date_last_updated: '2027-01-05T10:00:00.000Z',
      })
      await notify(id)
      const events = (await eventsOf(tx.id)).length
      const alerts = (await queuedOwnerAlerts(payload)).length
      // A leitura de antes (em análise), que chega atrasada.
      change(id, { ...DISPUTED, date_last_updated: '2027-01-04T10:00:00.000Z' })
      await notify(id)
      expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('settled')
      expect(await eventsOf(tx.id)).toHaveLength(events)
      expect(await queuedOwnerAlerts(payload)).toHaveLength(alerts)
      expect(await orderIssue(order.id)).toBe('contestado')
      // A mais nova grava.
      change(id, { ...REFUNDED, date_last_updated: '2027-01-06T10:00:00.000Z' })
      await notify(id)
      expect(await orderIssue(order.id)).toBe('estornado')
    })
  })

  test.each([
    ['estornado', { status: 'refunded', status_detail: 'refunded' }],
    ['contestado', { status: 'charged_back', status_detail: 'settled' }],
  ] as const)(
    'tentativa pendente lida %s: fecha como estornada, sem pedido (o carrinho não fica preso)',
    async (_name, mp) => {
      const id = nextId()
      const { tx } = await pending(id, { mp })
      const res = await notify(id)
      expect(await res.json()).toEqual({ received: true, result: 'refunded' })
      expect((await reload(tx.id)).status).toBe('refunded')
      expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    },
  )

  test.each([
    ['estornado', { status: 'refunded', status_detail: 'refunded' }],
    ['contestado', { status: 'charged_back', status_detail: 'settled' }],
  ] as const)(
    'tentativa sem id (o MP não respondeu ao criar) achada pela referência, lida %s: fecha como estornada, nunca fica presa',
    async (_name, mp) => {
      const id = nextId()
      const { tx } = await pending(id, { mp })
      // Como o initiatePayment a deixa quando o MP não respondeu: sem o id do pagamento.
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: tx.id } },
        data: { mercadopago: { paymentId: null, reference: tx.mercadopago!.reference } },
      })
      expect(await (await notify(id)).json()).toEqual({ received: true, result: 'refunded' })
      const after = await reload(tx.id)
      expect(after.status).toBe('refunded')
      expect(after.mercadopago?.paymentId).toBe(id)
      expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    },
  )

  test.each([
    ['estornado', { status: 'refunded', status_detail: 'refunded' }],
    ['contestado', { status: 'charged_back', status_detail: 'in_process' }],
  ] as const)(
    'fechada por ter sido lida %s e aprovada depois: a marca "aprovado sem pedido" e o aviso ao dono uma vez só, sem pedido',
    async (_name, mp) => {
      const id = nextId()
      const { tx } = await pending(id, { mp })
      expect(await (await notify(id)).json()).toMatchObject({ result: 'refunded' })
      await clearPaymentJobs(payload)
      change(id, { status: 'approved', status_detail: 'accredited' })
      const error = vi.spyOn(payload.logger, 'error')
      // `ignored`, nunca `already-settled` (que quer dizer "tem pedido").
      expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
      expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
      expect(await reload(tx.id)).toMatchObject({
        status: 'refunded',
        paymentIssue: 'aprovado sem pedido',
      })
      expect((await ordersFor(tx.id)).totalDocs).toBe(0)
      expect(error.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
          paymentId: id,
          transactionID: tx.id,
        },
      ])
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
      ])
    },
  )

  test('tentativa pendente aprovada com estorno parcial: nunca um pedido cheio; fica pendente e o alerta vai ao log', async () => {
    const id = nextId()
    const before = await stock(productID)
    const { tx } = await pending(id, {
      mp: { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
    // A marca põe o alerta no painel e barra a cobrança nova.
    expect(await reload(tx.id)).toMatchObject({
      status: 'pending',
      paymentIssue: 'aprovado sem pedido',
    })
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect(await stock(productID)).toBe(before)
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: pagamento estornado ou contestado sem pedido no Mercado Pago: conferir',
      transactionID: tx.id,
      paymentId: id,
    })
  })

  test('o pedido nasce no meio (outra liquidação ganhou a corrida): o estorno marca o pedido, nunca se perde', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { status: 'refunded', status_detail: 'refunded' } })
    const order = await payload.create({
      collection: 'orders',
      data: { customerEmail: 'cliente@exemplo.com.br', amount: 5000, currency: 'BRL' },
    })
    // A outra liquidação fecha a tentativa como paga, com o pedido, antes do fechamento daqui.
    const updateOne = payload.db.updateOne.bind(payload.db)
    let raced = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (!raced && args.collection === 'transactions' && args.data.status === 'refunded') {
        raced = true
        await updateOne({
          collection: 'transactions',
          where: { id: { equals: tx.id } },
          data: { status: 'succeeded', order: order.id },
        })
      }
      return updateOne(args)
    })
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'issue-marked' })
    expect(await orderIssue(order.id)).toBe('estornado')
  })

  test.each(['cancelled', 'expired', 'failed', 'refunded'] as const)(
    'tentativa %s que o MP lê aprovada já com estorno parcial: a marca "aprovado sem pedido", com um aviso só',
    async (status) => {
      const id = nextId()
      const mp = { status: 'approved', status_detail: 'partially_refunded' }
      const { tx } = await pending(id, { status, mp: { ...mp, partially_refunded: true } })
      await clearPaymentJobs(payload)
      expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
      await notify(id)
      expect(await reload(tx.id)).toMatchObject({ status, paymentIssue: 'aprovado sem pedido' })
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'estorno-sem-pedido', transaction: tx.id, payment: id },
      ])
    },
  )

  test('estorno parcial numa encerrada achada agora pela referência: a marca, e um aviso só', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      status: 'expired',
      mp: { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    })
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: tx.id } },
      data: { mercadopago: { paymentId: null, reference: tx.mercadopago!.reference } },
    })
    await clearPaymentJobs(payload)
    await notify(id)
    await notify(id)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('estorno parcial numa encerrada já marcada "valor diferente": a marca fica', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      status: 'expired',
      mp: { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'valor diferente' },
    })
    await notify(id)
    expect((await reload(tx.id)).paymentIssue).toBe('valor diferente')
  })

  test('tentativa em liquidação (`processing`): 500, e o MP reenvia o aviso', async () => {
    const id = nextId()
    await pending(id, {
      status: 'processing',
      mp: { status: 'charged_back', status_detail: 'in_process' },
    })
    expect((await notify(id)).status).toBe(500)
  })

  test('sem pedido, o mesmo aviso repetido (ex.: a consulta da tela a cada 10 s): o alerta vai ao log uma vez só', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      mp: { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    await notify(id)
    const alerts = error.mock.calls.filter(
      ([entry]) => (entry as { msg?: string }).msg === ISSUE_WITHOUT_ORDER_TEXT,
    )
    expect(alerts).toHaveLength(1)
    // O detalhe fica gravado na tentativa, com o evento do histórico.
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('partially_refunded')
  })

  test('sem pedido, aprovado e estornado em parte, lido de novo: segue "ignorado" (nunca "já liquidado", que deixaria cobrar de novo)', async () => {
    const id = nextId()
    await pending(id, {
      pix: true,
      mp: { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    })
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
  })

  test('sem pedido e achado pela referência (sem o id gravado): o alerta vai ao log', async () => {
    const id = nextId()
    // Tentativa sem a resposta da criação: sem o id do pagamento gravado.
    const { tx: withId } = await pending(nextId())
    const tx = await payload.update({
      collection: 'transactions',
      id: withId.id,
      data: { mercadopago: { paymentId: null } },
    })
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      ...PAYER_FROM_MP,
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
    expect(error).toHaveBeenCalledWith({
      msg: ISSUE_WITHOUT_ORDER_TEXT,
      transactionID: tx.id,
      paymentId: id,
    })
  })

  test('dois avisos do mesmo estorno ao mesmo tempo: um evento e um alerta só', async () => {
    const { id, tx } = await paidOrder()
    const before = (await eventsOf(tx.id)).length
    change(id, { status: 'refunded', status_detail: 'refunded' })
    const error = vi.spyOn(payload.logger, 'error')
    const results = await Promise.all([notify(id), notify(id)])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(await eventsOf(tx.id)).toHaveLength(before + 1)
    expect(
      error.mock.calls.filter(([entry]) =>
        (entry as { msg?: string }).msg?.startsWith('ALERTA: pagamento com problema'),
      ),
    ).toHaveLength(1)
  })

  test('o cancelamento de Pix lê o pedido pago já estornado em parte: conta como pago, nunca "aprovado sem pedido"', async () => {
    const { id, tx } = await paidOrder()
    change(id, {
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
    })
    cancelPaid = async () => {
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    const req = await createLocalReq({}, payload)
    expect(await cancelPix(req, gateway(), await reload(tx.id))).toBe('paid')
  })

  test('tentativa já fechada (cancelada) que o MP aprovou e estornou: nada muda; o alerta vai ao log', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      status: 'cancelled',
      mp: { status: 'charged_back', status_detail: 'in_process' },
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'ignored' })
    expect((await reload(tx.id)).status).toBe('cancelled')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: pagamento estornado ou contestado sem pedido no Mercado Pago: conferir',
      transactionID: tx.id,
      paymentId: id,
    })
  })
})

describe('aviso ao dono por e-mail e marca na tentativa (passo 2.5: P-1129, P-1139, P-1503, P-1907, D-0045)', () => {
  beforeEach(async () => {
    await clearPaymentJobs(payload)
    await clearPaymentAlertMarks(payload)
  })
  const alertsLogged = (error: { mock: { calls: unknown[][] } }, msg: string) =>
    error.mock.calls.filter(([entry]) => (entry as { msg?: string }).msg === msg)

  test('pedido pago sem estoque: o alerta no nível erro, e o aviso ao dono na fila com o pedido, a tentativa e o pagamento', async () => {
    const lone = await product(1)
    const id = nextId()
    const { tx } = await pending(id, { product: lone })
    await payload.update({ collection: 'products', id: lone, data: { inventory: 0 } })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    await notify(id)
    const [order] = (await ordersFor(tx.id)).docs
    expect(alertsLogged(error, 'Pedido pago sem estoque: reembolsar')).toHaveLength(1)
    expect(alertsLogged(warn, 'Pedido pago sem estoque: reembolsar')).toHaveLength(0)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'sem-estoque', order: order!.id, transaction: tx.id, payment: id },
    ])
  })

  test('pagamento em dobro: o aviso ao dono na fila com o 2º pedido, a tentativa, o carrinho e o pagamento', async () => {
    const [p1, p2] = [nextId(), nextId()]
    const a = await pending(p1)
    const b = await pending(p2, { cart: a.cart })
    await notify(p1)
    await clearPaymentJobs(payload)
    await notify(p2)
    const [second] = (await ordersFor(b.tx.id)).docs
    expect(await queuedOwnerAlerts(payload)).toEqual([
      {
        kind: 'pagamento-em-dobro',
        order: second!.id,
        transaction: b.tx.id,
        cart: a.cart.id,
        payment: p2,
      },
    ])
  })

  test('pedido normal: nenhum aviso ao dono', async () => {
    const id = nextId()
    // Produto próprio: o do arquivo pode ter acabado nos testes anteriores.
    await pending(id, { product: await product(5) })
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('a liquidação desfeita não deixa aviso na fila (ele entra na mesma transação do pedido)', async () => {
    const lone = await product(1)
    const id = nextId()
    await pending(id, { product: lone })
    await payload.update({ collection: 'products', id: lone, data: { inventory: 0 } })
    vi.spyOn(payload.db, 'commitTransaction').mockRejectedValueOnce(databaseError('08006'))
    expect((await notify(id)).status).toBe(500)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  // O estoque desfeito junto está provado em `mercadopago-order-creation` (aqui o produto está em 0).
  test('a fila falha ao enfileirar o aviso dentro da liquidação: tudo desfeito (sem pedido), 500 e o MP reenvia', async () => {
    const lone = await product(1)
    const id = nextId()
    const { tx } = await pending(id, { product: lone })
    await payload.update({ collection: 'products', id: lone, data: { inventory: 0 } })
    const queue = payload.jobs.queue.bind(payload.jobs)
    vi.spyOn(payload.jobs, 'queue').mockImplementation(((args: Parameters<typeof queue>[0]) =>
      'task' in args && args.task === 'avisoAoDono'
        ? Promise.reject(databaseError('08006'))
        : queue(args)) as typeof queue)
    expect((await notify(id)).status).toBe(500)
    expect((await ordersFor(tx.id)).totalDocs).toBe(0)
    expect((await reload(tx.id)).status).toBe('pending')
    expect(await queuedOtherPix(payload)).toEqual([])
    vi.restoreAllMocks()
    expect(await (await notify(id)).json()).toMatchObject({ result: 'order-created' })
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test.each([
    ['estornado', { status: 'refunded', status_detail: 'refunded' }],
    [
      'estorno-parcial',
      { status: 'approved', status_detail: 'partially_refunded', partially_refunded: true },
    ],
    ['contestado', { status: 'charged_back', status_detail: 'in_process' }],
  ] as const)(
    'pedido pago e depois %s: o aviso ao dono na fila uma vez só, mesmo com o aviso do MP repetido',
    async (kind, mp) => {
      const id = nextId()
      const { tx } = await pending(id, { product: await product(5) })
      await notify(id)
      const [order] = (await ordersFor(tx.id)).docs
      await clearPaymentJobs(payload)
      payments.set(id, { ...payments.get(id), ...mp })
      await notify(id)
      await notify(id)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind, order: order!.id, transaction: tx.id, payment: id },
      ])
    },
  )

  test('estorno ou contestação sem pedido: o aviso ao dono na fila uma vez só', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      status: 'cancelled',
      mp: { status: 'charged_back', status_detail: 'in_process' },
    })
    await notify(id)
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estorno-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test.each(['cancelled', 'expired'] as const)(
    'aprovado numa tentativa já %s: a marca "aprovado sem pedido" gravada (com o evento), o aviso ao dono e o alerta uma vez só',
    async (status) => {
      const id = nextId()
      const { tx } = await pending(id, { status })
      const error = vi.spyOn(payload.logger, 'error')
      await notify(id)
      await notify(id)
      const after = await reload(tx.id)
      expect(after.status).toBe(status)
      expect(after.paymentIssue).toBe('aprovado sem pedido')
      const events = await payload.find({
        collection: 'paymentEvents',
        where: { transaction: { equals: tx.id } },
        sort: '-createdAt',
        depth: 0,
        limit: 1,
      })
      expect(events.docs[0]).toMatchObject({
        changes: 'mercadopago.statusDetail, paymentIssue',
        mpStatus: 'approved',
        statusDetail: 'accredited',
      })
      expect(
        alertsLogged(error, 'Pagamento aprovado sem pedido: conferir e reembolsar'),
      ).toHaveLength(1)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
      ])
    },
  )

  // P-1159 (decisão do dono, 17/12/2026): o aviso do pagamento sem tentativa só sai com a loja no
  // ar; nos testes do PC, a conta de teste do MP é a mesma e o aviso seria falso.
  const live = () => {
    vi.stubEnv('NODE_ENV', 'production')
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
  }

  test('aprovado sem tentativa livre fora da loja no ar: só o alerta no log, nenhum aviso ao dono', async () => {
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      external_reference: crypto.randomUUID(),
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect((await notify(id)).status).toBe(200)
    expect(error).toHaveBeenCalledWith({
      msg: 'Pagamento aprovado sem pedido: conferir e reembolsar',
      paymentId: id,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('aprovado sem tentativa livre na loja: o aviso ao dono na fila, só com o id do pagamento', async () => {
    live()
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      external_reference: crypto.randomUUID(),
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'aprovado-sem-pedido', payment: id }])
  })

  // P-1159: sem tentativa, nada a marcar; o aviso junta pelo id do pagamento.
  test('aprovado sem tentativa livre, com o aviso do MP repetido: um aviso ao dono por pagamento', async () => {
    live()
    const approved = (id: string) =>
      payments.set(id, {
        id,
        status: 'approved',
        status_detail: 'accredited',
        external_reference: crypto.randomUUID(),
        transaction_amount: 50,
        currency_id: 'BRL',
      })
    const id = nextId()
    const other = nextId()
    approved(id)
    approved(other)
    await notify(id)
    await notify(id)
    await notify(other)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', payment: id },
      { kind: 'aprovado-sem-pedido', payment: other },
    ])
  })

  test('aprovado sem tentativa livre, dois avisos do MP ao mesmo tempo: um aviso ao dono só', async () => {
    live()
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      external_reference: crypto.randomUUID(),
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    const answers = await Promise.all([notify(id), notify(id), notify(id)])
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200])
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'aprovado-sem-pedido', payment: id }])
  })

  test('não aprovado sem tentativa livre: nenhum aviso ao dono', async () => {
    const id = nextId()
    payments.set(id, {
      id,
      status: 'rejected',
      status_detail: 'cc_rejected_other_reason',
      external_reference: crypto.randomUUID(),
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('aprovado com valor diferente: a marca "valor diferente" gravada, o aviso ao dono e o alerta uma vez só; a tentativa segue pendente', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { transaction_amount: 1 } })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    await notify(id)
    const after = await reload(tx.id)
    expect(after.status).toBe('pending')
    expect(after.paymentIssue).toBe('valor diferente')
    expect(
      alertsLogged(error, 'Pagamento aprovado com valor diferente da transação: pedido não criado'),
    ).toHaveLength(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-diferente', transaction: tx.id, payment: id },
    ])
  })

  // O valor que a loja não lê (formato novo do MP) não é "valor diferente" para o dono: pode
  // ser uma venda certa, e o aviso manda conferir antes de reembolsar.
  test('aprovado com o valor que a loja não conseguiu ler: a mesma marca, mas o aviso e o alerta próprios', async () => {
    const id = nextId()
    const { tx } = await pending(id, { mp: { transaction_amount: undefined } })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(id)
    await notify(id)
    const after = await reload(tx.id)
    expect(after.status).toBe('pending')
    expect(after.paymentIssue).toBe('valor diferente')
    expect(error.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Pagamento aprovado com valor que a loja não conseguiu ler: pedido não criado',
    ])
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-ilegivel', transaction: tx.id, payment: id },
    ])
  })

  // A tentativa com dinheiro sem pedido que volta aprovada depois do reembolso (ou da contestação)
  // avisa de novo, pelo pagamento lido: o valor que não se leu tem o aviso dele também aí.
  test.each([
    ['valor diferente', { transaction_amount: 1 }, 'valor-diferente'],
    ['valor diferente', { transaction_amount: undefined }, 'valor-ilegivel'],
    ['aprovado sem pedido', { transaction_amount: undefined }, 'aprovado-sem-pedido'],
  ] as const)('o aviso de novo da marca "%s" com %j: %s', (issue, read, kind) => {
    expect(moneyAlertOf(issue, { id: '1', ...read } as PaymentResponse)).toBe(kind)
  })

  test('aprovado com o valor que a loja não conseguiu ler, achado pela referência: o aviso e o alerta próprios', async () => {
    const id = nextId()
    const { tx: withId } = await pending(nextId())
    const tx = await payload.update({
      collection: 'transactions',
      id: withId.id,
      data: { mercadopago: { paymentId: null } },
    })
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
    expect((await reload(tx.id)).paymentIssue).toBe('valor diferente')
    expect(error.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Pagamento do MP com valor que a loja não conseguiu ler: paymentId não gravado',
    ])
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-ilegivel', transaction: tx.id, payment: id },
    ])
  })

  test('a fila falha ao enfileirar o aviso da marca: a marca é desfeita, 500, e o reenvio do MP marca e avisa', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'cancelled' })
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(databaseError('08006'))
    expect((await notify(id)).status).toBe(500)
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
    vi.restoreAllMocks()
    expect((await notify(id)).status).toBe(200)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('estorno sem pedido e a fila falha ao enfileirar o aviso: o detalhe é desfeito, 500, e o reenvio grava e avisa', async () => {
    const id = nextId()
    const { tx } = await pending(id, {
      status: 'cancelled',
      mp: { status: 'charged_back', status_detail: 'in_process' },
    })
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(databaseError('08006'))
    expect((await notify(id)).status).toBe(500)
    expect((await reload(tx.id)).mercadopago?.statusDetail ?? null).toBeNull()
    vi.restoreAllMocks()
    expect((await notify(id)).status).toBe(200)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estorno-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('aprovado sem tentativa livre e a fila falha ao enfileirar o aviso: 500, e o reenvio do MP avisa', async () => {
    live()
    const id = nextId()
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      external_reference: crypto.randomUUID(),
      transaction_amount: 50,
      currency_id: 'BRL',
    })
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(databaseError('08006'))
    expect((await notify(id)).status).toBe(500)
    vi.restoreAllMocks()
    expect((await notify(id)).status).toBe(200)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'aprovado-sem-pedido', payment: id }])
  })

  test('aprovado com valor diferente achado pela referência (sem o id gravado): marca, aviso e alerta uma vez só, nunca o "aprovado sem pedido"', async () => {
    const id = nextId()
    const { tx: withId } = await pending(nextId())
    const tx = await payload.update({
      collection: 'transactions',
      id: withId.id,
      data: { mercadopago: { paymentId: null } },
    })
    payments.set(id, {
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 1,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
    expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
    const after = await reload(tx.id)
    expect(after.paymentIssue).toBe('valor diferente')
    expect(after.mercadopago?.paymentId ?? null).toBeNull()
    expect(error.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Pagamento do MP com valor diferente da transação: paymentId não gravado',
    ])
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-diferente', transaction: tx.id, payment: id },
    ])
  })

  test('o webhook adianta a fila quando põe um aviso ao dono nela (contestação), e não no aviso repetido', async () => {
    const id = nextId()
    await pending(id, { product: await product(5) })
    await notify(id)
    payments.set(id, { ...payments.get(id), status: 'charged_back', status_detail: 'in_process' })
    kick.mockClear()
    await notify(id)
    expect(kick).toHaveBeenCalledTimes(1)
    await notify(id)
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('o webhook adianta a fila no aprovado sem pedido (a resposta é "ignorado")', async () => {
    const id = nextId()
    await pending(id, { status: 'expired' })
    kick.mockClear()
    expect(await (await notify(id)).json()).toMatchObject({ result: 'ignored' })
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('leitura velha do estorno parcial depois do total: nada muda na tentativa, nenhum aviso nem alerta', async () => {
    const id = nextId()
    const { tx } = await pending(id, { product: await product(5) })
    await notify(id)
    payments.set(id, { ...payments.get(id), status: 'refunded', status_detail: 'refunded' })
    await notify(id)
    await clearPaymentJobs(payload)
    const events = async () =>
      (
        await payload.find({
          collection: 'paymentEvents',
          where: { transaction: { equals: tx.id } },
          limit: 0,
        })
      ).totalDocs
    const before = await events()
    payments.set(id, {
      ...payments.get(id),
      status: 'approved',
      status_detail: 'partially_refunded',
      partially_refunded: true,
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(id)).json()).toEqual({ received: true, result: 'already-settled' })
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('refunded')
    expect(await events()).toBe(before)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect(error).not.toHaveBeenCalled()
  })

  describe('a contestação lida com o detalhe e sem ele', () => {
    /** Um pagamento com pedido, ou de uma tentativa encerrada sem pedido, a contestar. */
    async function disputable(withOrder: boolean) {
      const id = nextId()
      const { tx } = await pending(
        id,
        withOrder ? { product: await product(5) } : { status: 'cancelled' },
      )
      if (withOrder) await notify(id)
      await clearPaymentJobs(payload)
      const read = (status_detail?: string) =>
        ({ ...payments.get(id), status: 'charged_back', status_detail }) as PaymentResponse
      const settle = async (detail?: string) =>
        settlePayment(await createLocalReq({}, payload), read(detail))
      return { tx, settle }
    }
    const alerts = async () => (await queuedOwnerAlerts(payload)).length
    /** A leitura dos casos de contestação na fila (C2). */
    const caseReadings = async () =>
      (
        await payload.count({
          collection: 'payload-jobs',
          where: { taskSlug: { equals: 'avisoDeContestacao' } },
          overrideAccess: true,
        })
      ).totalDocs

    /**
     * Segura cada gravação do detalhe na tentativa até `go` deixar: as 2 leituras já viram a
     * tentativa como estava antes de qualquer uma gravar.
     */
    function holdWrites(go: (nth: number) => Promise<void>) {
      const updateOne = payload.db.updateOne.bind(payload.db)
      let nth = 0
      vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
        if (args.collection === 'transactions') await go(++nth)
        return updateOne(args)
      })
    }

    describe.each([
      ['com pedido', true],
      ['sem pedido', false],
    ])('%s', (_name, withOrder) => {
      test.each([
        ['em andamento', 'in_process'],
        ['resolvida', 'settled'],
      ])('%s, depois sem o detalhe, depois com ele: um aviso só', async (_state, detail) => {
        const { tx, settle } = await disputable(withOrder)
        await settle(detail)
        await settle(undefined)
        await settle(detail)
        expect(await alerts()).toBe(1)
        expect((await reload(tx.id)).mercadopago?.statusDetail).toBe(detail)
      })

      test('o detalhe `null` do MP conta como leitura sem o detalhe', async () => {
        const { tx, settle } = await disputable(withOrder)
        await settle('settled')
        await settle(null as never)
        expect(await alerts()).toBe(1)
        expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('settled')
      })

      test('a 1ª leitura já sem o detalhe avisa uma vez; a resolução, depois, avisa de novo', async () => {
        const { settle } = await disputable(withOrder)
        await settle(undefined)
        await settle(undefined)
        await settle('in_process')
        expect(await alerts()).toBe(1)
        await settle('settled')
        // Com pedido, o fim vem dos casos, que a fila lê (C2): a resolução põe a leitura na fila, sem
        // outro "contestado". Sem pedido, o aviso dele de novo.
        expect(await alerts()).toBe(withOrder ? 1 : 2)
        if (withOrder) expect(await caseReadings()).toBeGreaterThanOrEqual(2)
      })

      test('as 2 leituras ao mesmo tempo, uma com o detalhe e outra sem: um aviso só', async () => {
        const { settle } = await disputable(withOrder)
        let both = () => {}
        const together = new Promise<void>((resolve) => (both = resolve))
        holdWrites(async (nth) => {
          if (nth === 2) both()
          await together
        })
        await Promise.all([settle('in_process'), settle(undefined)])
        expect(await alerts()).toBe(1)
      })

      test('a resolvida grava enquanto a leitura sem o detalhe espera: um aviso só, e o detalhe fica', async () => {
        const { tx, settle } = await disputable(withOrder)
        let resolved = () => {}
        const done = new Promise<void>((resolve) => (resolved = resolve))
        let waiting = () => {}
        const held = new Promise<void>((resolve) => (waiting = resolve))
        holdWrites(async (nth) => {
          if (nth !== 1) return
          waiting()
          await done
        })
        const blank = settle(undefined)
        await held
        await settle('settled')
        resolved()
        await blank
        expect(await alerts()).toBe(1)
        expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('settled')
      })
    })
  })

  test('contestada, aprovada de novo e contestada outra vez sem o detalhe: a 2ª contestação avisa', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'cancelled' })
    const read = async (mp: Partial<PaymentResponse>) =>
      settlePayment(await createLocalReq({}, payload), {
        ...payments.get(id),
        ...mp,
      } as PaymentResponse)
    await read({ status: 'charged_back', status_detail: 'in_process' })
    await read({})
    await clearPaymentJobs(payload)
    await read({ status: 'charged_back', status_detail: undefined })
    await read({ status: 'charged_back', status_detail: undefined })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estorno-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('já marcada, reembolsada e aprovada de novo: o detalhe novo e outro aviso ao dono, uma vez só', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'expired' })
    await notify(id)
    const approved = payments.get(id)
    payments.set(id, { ...approved, status: 'refunded', status_detail: 'refunded' })
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('refunded')
    await clearPaymentJobs(payload)
    payments.set(id, approved!)
    await notify(id)
    await notify(id)
    expect(await reload(tx.id)).toMatchObject({
      paymentIssue: 'aprovado sem pedido',
      mercadopago: { statusDetail: 'accredited' },
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('já marcada, contestada e aprovada de novo (a loja ganhou a disputa): outro aviso de dinheiro sem pedido, uma vez só', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'expired' })
    await notify(id)
    const approved = payments.get(id)
    payments.set(id, { ...approved, status: 'charged_back', status_detail: 'in_process' })
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('in_process')
    await clearPaymentJobs(payload)
    payments.set(id, approved!)
    await notify(id)
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('accredited')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('contestada numa situação que a loja não conhece e aprovada de novo: o aviso de dinheiro sem pedido sai, uma vez só', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'expired' })
    await notify(id)
    const approved = payments.get(id)
    for (const status_detail of ['in_process', 'nova']) {
      payments.set(id, { ...approved, status: 'charged_back', status_detail })
      await notify(id)
    }
    await clearPaymentJobs(payload)
    payments.set(id, approved!)
    await notify(id)
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('já com estorno parcial, contestada e ganha pela loja: o aviso é o de dinheiro sem pedido, uma vez só', async () => {
    const id = nextId()
    const partial = { status_detail: 'partially_refunded', partially_refunded: true }
    const { tx } = await pending(id, { status: 'expired', mp: partial })
    await notify(id)
    const approved = payments.get(id)
    payments.set(id, {
      ...approved,
      status: 'charged_back',
      status_detail: 'in_process',
      partially_refunded: undefined,
    })
    await notify(id)
    await clearPaymentJobs(payload)
    payments.set(id, approved!)
    await notify(id)
    await notify(id)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('aprovada com um detalhe de contestação: não grava um detalhe que a daria por devolvida', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'expired', mp: { status_detail: 'settled' } })
    await notify(id)
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('approved')
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  describe('"valor diferente" sem o id gravado, pelo aviso do MP', () => {
    async function withoutId() {
      const id = nextId()
      const { tx } = await pending(id, { mp: { transaction_amount: 1 } })
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: tx.id } },
        data: { mercadopago: { paymentId: null, reference: tx.mercadopago!.reference } },
      })
      await notify(id)
      await clearPaymentJobs(payload)
      return { id, tx, approved: payments.get(id)! }
    }

    test('contestada → fecha e avisa; aprovada de novo → avisa outra vez, cada um uma vez só', async () => {
      const { id, tx, approved } = await withoutId()
      payments.set(id, { ...approved, status: 'charged_back', status_detail: 'in_process' })
      await notify(id)
      await notify(id)
      expect((await reload(tx.id)).status).toBe('refunded')
      payments.set(id, approved)
      await notify(id)
      await notify(id)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'estorno-sem-pedido', transaction: tx.id, payment: id },
        { kind: 'valor-diferente', transaction: tx.id, payment: id },
      ])
    })

    test('reembolsada inteira → fecha com o detalhe "refunded" (o alerta do painel some), sem aviso', async () => {
      const { id, tx, approved } = await withoutId()
      payments.set(id, { ...approved, status: 'refunded', status_detail: 'refunded' })
      await notify(id)
      expect(await reload(tx.id)).toMatchObject({
        status: 'refunded',
        mercadopago: { statusDetail: 'refunded' },
      })
      expect(await queuedOwnerAlerts(payload)).toEqual([])
    })
  })

  test('já marcada e reembolsada inteira, com outro detalhe do MP: grava "refunded" (é ele que a tela e o painel leem)', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'expired' })
    await notify(id)
    payments.set(id, { ...payments.get(id), status: 'refunded', status_detail: 'accredited' })
    await notify(id)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe('refunded')
  })

  test('estornada que volta a aprovada, 2 avisos do MP ao mesmo tempo: uma marca, um evento e um aviso só', async () => {
    const id = nextId()
    const { tx } = await pending(id, { status: 'refunded' })
    await clearPaymentJobs(payload)
    const updateOne = payload.db.updateOne.bind(payload.db)
    let arrived = 0
    let both = () => {}
    const together = new Promise<void>((resolve) => (both = resolve))
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && 'paymentIssue' in args.data) {
        if (++arrived === 2) both()
        await together
      }
      return updateOne(args)
    })
    const results = await Promise.all([notify(id), notify(id)])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(arrived).toBe(2)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    const { totalDocs } = await payload.count({
      collection: 'paymentEvents',
      where: { and: [{ transaction: { equals: tx.id } }, { mpStatus: { equals: 'approved' } }] },
    })
    expect(totalDocs).toBe(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: id },
    ])
  })

  test('a contestação que anda (em análise → resolvida): um "contestado" só, a marca igual, e os casos na fila a cada passo', async () => {
    const id = nextId()
    const { tx } = await pending(id, { product: await product(5) })
    await notify(id)
    const [order] = (await ordersFor(tx.id)).docs
    payments.set(id, { ...payments.get(id), status: 'charged_back', status_detail: 'in_process' })
    await notify(id)
    payments.set(id, { ...payments.get(id), status: 'charged_back', status_detail: 'settled' })
    await notify(id)
    const alert = { kind: 'contestado', order: order!.id, transaction: tx.id, payment: id }
    expect(await queuedOwnerAlerts(payload)).toEqual([alert])
    const { totalDocs } = await payload.count({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: 'avisoDeContestacao' } },
      overrideAccess: true,
    })
    expect(totalDocs).toBe(2)
  })
})
