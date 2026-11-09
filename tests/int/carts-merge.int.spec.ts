import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { DOUBLE_PAYMENT } from '@/lib/orderIssue'
import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import type { Cart, Transaction, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { webhookRequest } from '../helpers/mercadopagoWebhook'

/**
 * Login com carrinho de convidado (endpoint `/:id/merge` do plugin): as transações do
 * carrinho de convidado passam para o carrinho da conta antes de ele ser apagado, para o
 * Pix gerado como convidado continuar ligado à compra (reconciliação e "pagamento em
 * dobro" valem no carrinho da conta). Não move se algum dos dois já foi comprado.
 */
let payload: Payload
const startedAt = new Date()
let productID: number
const PRICE = 2000
const SECRET = 'segredo-de-teste-do-webhook'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
const PURCHASED = 'Este carrinho já foi comprado.'
const CPF = '12345678909'
const CARD = {
  payment: { method: 'card', token: 'tok_1', paymentMethodID: 'master', installments: 1 },
  payer: { cpf: CPF },
}

/** Pagamentos "no MP": o webhook e a reconciliação leem daqui. */
let payments: Map<string, Partial<PaymentResponse>>
let charged: number
let seq = 7_000_000
const nextId = () => String(++seq)

const gateway = (): MercadoPagoGateway => ({
  async createPayment(body) {
    charged++
    const id = nextId()
    const created = {
      id: Number(id),
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: body.transaction_amount,
      currency_id: 'BRL',
      external_reference: body.external_reference,
      payment_method_id: body.payment_method_id,
    }
    payments.set(id, created)
    return created as never
  },
  async getPayment(id) {
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    return p as PaymentResponse
  },
  async searchPayments() {
    throw new Error('não usado aqui')
  },
})
const adapter = mercadoPagoAdapter({ gateway })
const webhook = adapter.endpoints!.find((e) => e.path === '/webhooks')!.handler

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Defumador',
        slug: `defumador-${startedAt.getTime()}`,
        _status: 'published',
        layout: [],
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: PRICE,
      },
    })
  ).id
})
beforeEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  payments = new Map()
  charged = 0
})
afterEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

const customer = () =>
  payload.create({
    collection: 'users',
    data: {
      email: `cliente-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
  })

const cart = (data: Partial<Cart> = {}) =>
  payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL', ...data },
  })

/** O segredo do convidado só sai na criação (afterRead do plugin) ou direto do banco. */
const secretOf = async (guest: Cart) =>
  guest.secret ??
  (await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: guest.id } } }))
    ?.secret

/** Pix com QR mostrado no carrinho (`pending` com `paymentId`), ainda pendente no MP. */
async function pixOn(cartID: number, status: Transaction['status'] = 'pending') {
  const paymentId = nextId()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 2 * PRICE,
      currency: 'BRL',
      cart: cartID,
      items: [{ product: productID, quantity: 2, title: 'Defumador', unitPrice: PRICE }],
      paymentMethod: 'mercadopago',
      status,
      mercadopago: { paymentId, paymentMethodId: 'pix', reference: crypto.randomUUID() },
    },
  })
  payments.set(paymentId, {
    id: Number(paymentId),
    status: 'pending',
    status_detail: 'pending_waiting_transfer',
    transaction_amount: (2 * PRICE) / 100,
    currency_id: 'BRL',
    external_reference: tx.mercadopago!.reference!,
    payment_method_id: 'pix',
  })
  return { tx, paymentId }
}

/** O MP aprova o pagamento (o cliente pagou o QR). */
const approve = (paymentId: string) =>
  payments.set(paymentId, {
    ...payments.get(paymentId),
    status: 'approved',
    status_detail: 'accredited',
  })

/** Cartão já aprovado no MP (`pending` com `paymentId`, à espera do webhook) pelos itens do carrinho. */
async function paidCardOn(cartID: number, quantity: number) {
  const paymentId = nextId()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: quantity * PRICE,
      currency: 'BRL',
      cart: cartID,
      items: [{ product: productID, quantity, title: 'Defumador', unitPrice: PRICE }],
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { paymentId, paymentMethodId: 'master', reference: crypto.randomUUID() },
    },
  })
  payments.set(paymentId, {
    id: Number(paymentId),
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: (quantity * PRICE) / 100,
    currency_id: 'BRL',
    external_reference: tx.mercadopago!.reference!,
    payment_method_id: 'master',
  })
  return { tx, paymentId }
}

const mergeEndpoint = () =>
  (payload.collections.carts.config.endpoints || []).find(
    (e) => e.path === '/:id/merge' && e.method === 'post',
  )!

/** POST /api/carts/:id/merge como o provider do navegador faz no login. */
async function merge(user: User, target: Cart, source: Cart, secret: string | null | undefined) {
  const req = Object.assign(await createLocalReq({ user }, payload), {
    routeParams: { id: String(target.id) },
    data: { sourceCartID: source.id, sourceSecret: secret },
  })
  const res = await mergeEndpoint().handler(req)
  return { status: res.status, body: (await res.json()) as { success?: boolean } }
}

async function initiateCard(user: User, cartID: number) {
  const current = await payload.findByID({ collection: 'carts', id: cartID, depth: 0 })
  const req = await createLocalReq({ user }, payload)
  req.data = CARD
  return adapter.initiatePayment({
    data: {
      cart: current as never,
      currency: 'BRL',
      customerEmail: user.email,
      billingAddress: {} as never,
    },
    req,
    transactionsSlug: 'transactions',
  })
}

const notify = async (paymentId: string) =>
  webhook(await webhookRequest(payload, paymentId, { secret: SECRET }))

const cartExists = async (id: number) =>
  (await payload.find({ collection: 'carts', depth: 0, where: { id: { equals: id } } }))
    .totalDocs === 1
const cartOf = async (txID: number) =>
  (await payload.findByID({ collection: 'transactions', id: txID, depth: 0 })).cart
const itemsOf = async (cartID: number) =>
  (await payload.findByID({ collection: 'carts', id: cartID, depth: 0 })).items?.map((i) => [
    i.product,
    i.quantity,
  ])
const ordersFor = (txID: number) =>
  payload.find({ collection: 'orders', depth: 0, where: { transactions: { equals: txID } } })
const stock = async () =>
  (await payload.findByID({ collection: 'products', id: productID })).inventory

/** Convidado com Pix pendente faz login tendo já um carrinho na conta. */
async function guestWithPixLogsIn() {
  const user = await customer()
  const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
  const guest = await cart()
  const pix = await pixOn(guest.id)
  const res = await merge(user, account, guest, await secretOf(guest))
  expect(res).toMatchObject({ status: 200, body: { success: true } })
  return { user, account, guest, ...pix }
}

describe('mescla do carrinho de convidado no login', () => {
  test('Pix pendente no carrinho de convidado → a transação passa para o carrinho da conta, o de convidado é apagado, itens somados', async () => {
    const { account, guest, tx } = await guestWithPixLogsIn()
    expect(await cartOf(tx.id)).toBe(account.id)
    expect(await cartExists(guest.id)).toBe(false)
    expect(await itemsOf(account.id)).toEqual([[productID, 3]])
  })

  test('depois da mescla, o Pix antigo é pago e o cliente tenta o cartão no carrinho da conta → pedido do Pix, 409 "já comprado", cartão não cobrado', async () => {
    const before = await stock()
    const { user, account, tx, paymentId } = await guestWithPixLogsIn()
    approve(paymentId)
    const result = await initiateCard(user, account.id)
    expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
    expect(charged).toBe(0)
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]!.stockIssue ?? null).toBeNull()
    expect(await stock()).toBe(before! - 2)
  })

  test('depois da mescla, o cliente paga o carrinho da conta no cartão e o Pix antigo também é pago → 2º pedido "pagamento em dobro", estoque baixado uma vez', async () => {
    const before = await stock()
    const { user, account, tx, paymentId } = await guestWithPixLogsIn()
    const card = (await initiateCard(user, account.id)) as { paymentID?: string; error?: true }
    expect(card.error).toBeUndefined()
    expect(charged).toBe(1)
    expect((await notify(card.paymentID!)).status).toBe(200)
    expect(await stock()).toBe(before! - 3)

    approve(paymentId)
    expect((await notify(paymentId)).status).toBe(200)
    const orders = (await ordersFor(tx.id)).docs
    expect(orders).toHaveLength(1)
    expect(orders[0]!.stockIssue).toBe(DOUBLE_PAYMENT)
    expect(await stock()).toBe(before! - 3)
  })

  test('sem transação no carrinho de convidado → mescla normal do plugin (itens somados, convidado apagado)', async () => {
    const user = await customer()
    const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const res = await merge(user, account, guest, await secretOf(guest))
    expect(res).toMatchObject({ status: 200, body: { success: true } })
    expect(await cartExists(guest.id)).toBe(false)
    expect(await itemsOf(account.id)).toEqual([[productID, 3]])
  })

  test.each([
    ['já comprado (purchasedAt)', { purchasedAt: new Date().toISOString() }, 'pending'],
    ['com transação succeeded', {}, 'succeeded'],
  ] as const)(
    'carrinho de convidado %s → nada movido: itens somados, o de convidado fica com a transação',
    async (_, guestData, status) => {
      const user = await customer()
      const account = await cart({
        customer: user.id,
        items: [{ product: productID, quantity: 1 }],
      })
      const guest = await cart(guestData)
      const { tx } = await pixOn(guest.id, status)
      const res = await merge(user, account, guest, await secretOf(guest))
      expect(res).toMatchObject({ status: 200, body: { success: true } })
      expect(await cartOf(tx.id)).toBe(guest.id)
      expect(await cartExists(guest.id)).toBe(true)
      expect(await itemsOf(account.id)).toEqual([[productID, 3]])
    },
  )

  test('carrinho da conta já comprado → nada movido, o de convidado fica com a transação', async () => {
    const user = await customer()
    const account = await cart({
      customer: user.id,
      items: [{ product: productID, quantity: 1 }],
      purchasedAt: new Date().toISOString(),
    })
    const guest = await cart()
    const { tx } = await pixOn(guest.id)
    const res = await merge(user, account, guest, await secretOf(guest))
    expect(res).toMatchObject({ status: 200, body: { success: true } })
    expect(await cartOf(tx.id)).toBe(guest.id)
    expect(await cartExists(guest.id)).toBe(true)
  })

  test('segredo errado → 404 do plugin, nada movido, nada apagado', async () => {
    const user = await customer()
    const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const { tx } = await pixOn(guest.id)
    const res = await merge(user, account, guest, 'segredo-errado')
    expect(res).toMatchObject({ status: 404, body: { success: false } })
    expect(await cartOf(tx.id)).toBe(guest.id)
    expect(await cartExists(guest.id)).toBe(true)
    expect(await itemsOf(account.id)).toEqual([[productID, 1]])
  })

  test('pelo navegador (corpo JSON do POST, sem req.data) → transação movida, convidado apagado', async () => {
    const user = await customer()
    const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const { tx } = await pixOn(guest.id)
    const request = new Request(`http://localhost:3000/api/carts/${account.id}/merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceCartID: guest.id, sourceSecret: await secretOf(guest) }),
    })
    const req = await createLocalReq({ req: request as never, user }, payload)
    req.routeParams = { id: String(account.id) }
    expect(req.data).toBeUndefined()
    const res = await mergeEndpoint().handler(req)
    expect(res.status).toBe(200)
    expect(await cartOf(tx.id)).toBe(account.id)
    expect(await cartExists(guest.id)).toBe(false)
    expect(await itemsOf(account.id)).toEqual([[productID, 3]])
  })

  test('carrinho da conta é de outro usuário → nada movido, transação continua no de convidado', async () => {
    const owner = await customer()
    const intruder = await customer()
    const account = await cart({ customer: owner.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const { tx } = await pixOn(guest.id)
    const outcome = await merge(intruder, account, guest, await secretOf(guest)).then(
      (r) => r.status,
      (error: Error) => `erro: ${error.name}`,
    )
    expect(outcome).not.toBe(200)
    expect(await cartOf(tx.id)).toBe(guest.id)
    expect(await cartExists(guest.id)).toBe(true)
    expect(await itemsOf(account.id)).toEqual([[productID, 1]])
  })

  test('o delete do carrinho de convidado falha no banco → 500 em pt-BR, nada gravado (nem itens nem transação movida)', async () => {
    const user = await customer()
    const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const { tx } = await pixOn(guest.id)
    const deleteOne = payload.db.deleteOne.bind(payload.db)
    vi.spyOn(payload.db, 'deleteOne').mockImplementation(async (args) => {
      if (args.collection === 'carts') throw new Error('banco fora do ar')
      return deleteOne(args)
    })
    const res = await merge(user, account, guest, await secretOf(guest))
    expect(res).toMatchObject({
      status: 500,
      body: { success: false, message: 'Não foi possível juntar os carrinhos. Tente de novo.' },
    })
    expect(await cartOf(tx.id)).toBe(guest.id)
    expect(await cartExists(guest.id)).toBe(true)
    expect(await itemsOf(account.id)).toEqual([[productID, 1]])
  })

  test('webhook leu o Pix ainda no carrinho de convidado e a mescla o moveu antes de ele travar a transação → o carrinho da conta fica comprado; 2º pagamento dele é "pagamento em dobro"', async () => {
    const before = await stock()
    const user = await customer()
    const account = await cart({ customer: user.id, items: [{ product: productID, quantity: 1 }] })
    const guest = await cart()
    const { tx, paymentId } = await pixOn(guest.id)
    approve(paymentId)
    const secret = await secretOf(guest)
    // A mescla roda depois de o webhook ler a transação (cart = convidado) e logo antes de
    // ele travá-la (status → processing): a linha travada já aponta para o carrinho da conta.
    const updateOne = payload.db.updateOne.bind(payload.db)
    let merged = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const claiming =
        args.collection === 'transactions' &&
        (args.data as { status?: string }).status === 'processing'
      if (claiming && !merged) {
        merged = true
        expect(await merge(user, account, guest, secret)).toMatchObject({ status: 200 })
      }
      return updateOne(args)
    })
    expect(await (await notify(paymentId)).json()).toMatchObject({ result: 'order-created' })
    expect(merged).toBe(true)
    expect(await cartExists(guest.id)).toBe(false)
    expect(await cartOf(tx.id)).toBe(account.id)
    const purchasedAt = (await payload.findByID({ collection: 'carts', id: account.id, depth: 0 }))
      .purchasedAt
    expect(purchasedAt).toBeTruthy()
    expect((await ordersFor(tx.id)).docs[0]!.stockIssue ?? null).toBeNull()
    expect(await stock()).toBe(before! - 2)

    // O cliente paga o carrinho da conta de novo (cartão aprovado) → pagamento em dobro, sem baixar estoque.
    const card = await paidCardOn(account.id, 3)
    expect(await (await notify(card.paymentId)).json()).toMatchObject({ result: 'order-created' })
    expect((await ordersFor(card.tx.id)).docs[0]!.stockIssue).toBe(DOUBLE_PAYMENT)
    expect(await stock()).toBe(before! - 2)
  })

  test('fora da mescla, apagar o carrinho da conta com a transação movida continua recusado', async () => {
    const { account } = await guestWithPixLogsIn()
    await expect(payload.delete({ collection: 'carts', id: account.id })).rejects.toThrow(
      'Este carrinho tem pagamento registrado e não pode ser apagado.',
    )
    expect(await cartExists(account.id)).toBe(true)
  })
})
