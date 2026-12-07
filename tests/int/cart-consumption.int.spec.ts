import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { lockCart } from '@/collections/Carts/lockCart'
import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import type { Cart, Transaction, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { type NotifyOptions, webhookRequest } from '../helpers/mercadopagoWebhook'
import { shippingData } from '../helpers/shippingData'

/**
 * Decisão do dono (07/12/2026): pagar um Pix tira do carrinho só o que foi pago (o retrato
 * da tentativa); o que entrou depois fica para outra compra. A subtração acontece uma vez só,
 * quando o pedido nasce, na mesma transação do banco, com a linha do carrinho travada; as
 * edições do cliente (as rotas de item do plugin) travam a mesma linha antes de ler.
 */
let payload: Payload
const startedAt = new Date()
const SECRET = 'segredo-de-teste-do-webhook'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
let payments: Map<string, Partial<PaymentResponse>>

const gateway = (): MercadoPagoGateway => ({
  async createPayment() {
    throw new Error('não usado aqui')
  },
  async getPayment(id) {
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    return p as PaymentResponse
  },
  async cancelPayment() {
    throw new Error('não usado aqui')
  },
  async searchPayments() {
    throw new Error('não usado aqui')
  },
})
const handler = mercadoPagoAdapter({ gateway }).endpoints!.find(
  (e) => e.path === '/webhooks',
)!.handler
const notify = async (paymentId: string, opts: Partial<NotifyOptions> = {}) =>
  handler(await webhookRequest(payload, paymentId, { secret: SECRET, ...opts }))

const ids = {} as { vela: number; guia: number; ervas: number }
let customer: User

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload)
  const product = async (title: string) =>
    (
      await payload.create({
        collection: 'products',
        data: {
          gallery: [{ image }],
          title,
          slug: `consumo-${Date.now()}-${Math.random()}`,
          _status: 'published',
          ...shippingData(),
          inventory: 50,
          priceInBRLEnabled: true,
          priceInBRL: 1000,
        },
      })
    ).id
  ids.vela = await product('Vela de consumo')
  ids.guia = await product('Guia de consumo')
  ids.ervas = await product('Ervas de consumo')
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  const user = (roles: User['roles']) =>
    payload.create({
      collection: 'users',
      data: {
        email: `consumo-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles,
      },
    })
  await user(['admin'])
  customer = await user(['customer'])
})
beforeEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  payments = new Map()
})
afterEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

type Line = { product: number; quantity: number }
let seq = 7_000_000
const nextId = () => String(++seq)

/**
 * Carrinho do cliente como está agora (`cartItems`) e um Pix pago do retrato `paid`. A
 * tentativa nasce na versão de agora do carrinho, como o `initiatePayment` grava.
 */
async function paidPix(cartItems: Line[], paid: Line[], cart?: Cart) {
  const paymentId = nextId()
  const theCart =
    cart ??
    (await payload.create({
      collection: 'carts',
      data: { customer: customer.id, items: cartItems, currency: 'BRL' },
    }))
  const amount = paid.reduce((sum, l) => sum + 1000 * l.quantity, 0)
  const cartVersion = (await cartNow(theCart.id))?.checkoutVersion ?? 0
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      cartVersion,
      customerEmail: 'cliente@exemplo.com.br',
      amount,
      currency: 'BRL',
      cart: theCart.id,
      items: paid.map((l) => ({ ...l, title: 'Item', unitPrice: 1000 })),
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { paymentId, reference: crypto.randomUUID(), paymentMethodId: 'pix' },
    },
  })
  payments.set(paymentId, {
    id: paymentId,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: amount / 100,
    currency_id: 'BRL',
    payment_method_id: 'pix',
    external_reference: tx.mercadopago!.reference!,
  })
  return { cart: theCart, tx, paymentId }
}

function cartNow(id: number) {
  return payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: id } } })
}
/** As linhas do carrinho (produto e quantidade), na ordem. */
const lines = async (id: number) =>
  ((await cartNow(id))?.items ?? []).map((i) => ({
    product: typeof i.product === 'object' ? i.product!.id : i.product,
    quantity: i.quantity,
  }))
const orderOf = async (tx: Transaction) =>
  (
    await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { equals: tx.id } },
    })
  ).docs

/** Id de uma linha de array, no formato do Payload (24 dígitos hexadecimais). */
const rowID = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24)

/** Bloqueios esperando neste banco: o 2º lado chegou à trava e está parado nela. */
const waitingLocks = async () => {
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    // A espera por uma linha travada é um `transactionid` sem banco: filtra pela sessão.
    sql`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where not l.granted and a.datname = current_database()`,
  )
  return (rows[0] as { n: number }).n
}

describe('pagamento: só o que foi pago sai do carrinho', () => {
  test('item posto depois do Pix → o pedido é o do Pix; o item novo fica no carrinho, aberto', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    const [order] = await orderOf(tx)
    expect(order!.items!.map((i) => [i.product, i.quantity])).toEqual([[ids.vela, 1]])
    expect((await cartNow(cart.id))?.purchasedAt ?? null).toBeNull()
    expect(await lines(cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('mais unidades depois do Pix (pagou 2, o carrinho tem 3) → fica 1', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 2 }],
    )
    await notify(paymentId)
    expect(await lines(cart.id)).toEqual([{ product: ids.vela, quantity: 1 }])
    expect((await cartNow(cart.id))?.purchasedAt ?? null).toBeNull()
  })

  test('diminuiu depois do Pix (pagou 3, o carrinho tem 1) → o pedido sai com 3; a linha sai, o resto fica', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect((await orderOf(tx))[0]!.items!.map((i) => i.quantity)).toEqual([3])
    expect(await lines(cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('diminuiu a única linha (pagou 3, o carrinho tem 1) → nada sobra: o carrinho vira comprado, como antes', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 1 }],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect((await cartNow(cart.id))?.purchasedAt).toBeTruthy()
  })

  test('tirou um item depois do Pix → ele vai no pedido (foi pago); o carrinho perde só o resto do pago', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [
        { product: ids.guia, quantity: 1 },
        { product: ids.ervas, quantity: 2 },
      ],
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
    )
    await notify(paymentId)
    expect((await orderOf(tx))[0]!.items!.map((i) => i.product)).toEqual([ids.vela, ids.guia])
    expect(await lines(cart.id)).toEqual([{ product: ids.ervas, quantity: 2 }])
  })

  test('duas linhas do mesmo item (o "Desfazer") somam o pago: pagou 3 em 2 + 1 → as duas saem', async () => {
    const { cart, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 2 },
        { product: ids.guia, quantity: 1 },
        { product: ids.vela, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect(await lines(cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('carrinho igual ao Pix → comprado, como antes (o vigia, a Confirmação e a trava não mudam)', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 2 }],
      [{ product: ids.vela, quantity: 2 }],
    )
    await notify(paymentId)
    expect((await cartNow(cart.id))?.purchasedAt).toBeTruthy()
  })
})

describe('pagamento: a subtração acontece uma vez só (condição 1 do dono)', () => {
  test('o mesmo webhook 2 vezes → o carrinho é subtraído uma vez', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    await notify(paymentId)
    expect(await lines(cart.id)).toEqual([{ product: ids.vela, quantity: 2 }])
  })

  test('o mesmo pagamento por 2 caminhos ao mesmo tempo (webhook duplicado, reconciliação) → subtraído uma vez', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await Promise.all([notify(paymentId), notify(paymentId), notify(paymentId)])
    expect(await lines(cart.id)).toEqual([{ product: ids.vela, quantity: 2 }])
    expect(await orderOf(tx)).toHaveLength(1)
  })
})

describe('pagamento × edição do cliente ao mesmo tempo (condição 2 do dono)', () => {
  test('a edição do cliente segura a linha do carrinho → o pagamento espera e subtrai do carrinho já editado; as duas mudanças ficam', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 1 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    const edit = await createLocalReq({}, payload)
    await initTransaction(edit)
    try {
      await lockCart(edit, cart.id)
      const settling = notify(paymentId)
      // O pagamento chegou à linha travada e espera nela.
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        // Gravação direta (como a do plugin chega ao banco): cada linha com o id dela.
        data: {
          items: [
            { id: rowID(), product: ids.vela, quantity: 1 },
            { id: rowID(), product: ids.guia, quantity: 1 },
          ],
        },
        req: edit,
      })
      await commitTransaction(edit)
      await settling
    } catch (error) {
      await killTransaction(edit)
      throw error
    }
    expect(await lines(cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
    expect((await cartNow(cart.id))?.purchasedAt ?? null).toBeNull()
  }, 30_000)

  test('o pagamento segura a linha do carrinho → o "Adicionar" do cliente espera e soma ao carrinho já subtraído; as duas mudanças ficam', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        items: [
          { product: ids.vela, quantity: 1 },
          { product: ids.guia, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const addItem = payload.collections.carts.config.endpoints
      ? (payload.collections.carts.config.endpoints || []).find(
          (e) => e.path === '/:id/add-item' && e.method === 'post',
        )!
      : undefined
    // O lado do pagamento: a linha travada e a subtração gravada antes do commit.
    const settle = await createLocalReq({}, payload)
    await initTransaction(settle)
    let adding: Promise<Response>
    try {
      await lockCart(settle, cart.id)
      const req: PayloadRequest = await createLocalReq({ user: customer }, payload)
      req.payloadAPI = 'REST'
      Object.assign(req, {
        routeParams: { id: String(cart.id) },
        data: { item: { product: ids.ervas }, quantity: 1 },
      })
      adding = Promise.resolve(addItem!.handler(req))
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: { items: [{ id: rowID(), product: ids.guia, quantity: 1 }] },
        req: settle,
      })
      await commitTransaction(settle)
    } catch (error) {
      await killTransaction(settle)
      throw error
    }
    expect((await adding!).status).toBe(200)
    expect(await lines(cart.id)).toEqual([
      { product: ids.guia, quantity: 1 },
      { product: ids.ervas, quantity: 1 },
    ])
  }, 30_000)
})

describe('pagamento × edição do convidado (o segredo no corpo, como o provider do plugin manda)', () => {
  test('o pagamento segura a linha do carrinho do convidado → o "Adicionar" espera e soma ao carrinho já subtraído', async () => {
    const created = await payload.create({
      collection: 'carts',
      data: {
        items: [
          { product: ids.vela, quantity: 1 },
          { product: ids.guia, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const secret = (await cartNow(created.id))!.secret!
    const addItem = (payload.collections.carts.config.endpoints || []).find(
      (e) => e.path === '/:id/add-item' && e.method === 'post',
    )!
    const settle = await createLocalReq({}, payload)
    await initTransaction(settle)
    let adding: Promise<Response>
    try {
      await lockCart(settle, created.id)
      const req: PayloadRequest = await createLocalReq({}, payload)
      req.payloadAPI = 'REST'
      Object.assign(req, {
        routeParams: { id: String(created.id) },
        data: { item: { product: ids.ervas }, quantity: 1, secret },
      })
      adding = Promise.resolve(addItem.handler(req))
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: created.id } },
        data: { items: [{ id: rowID(), product: ids.guia, quantity: 1 }] },
        req: settle,
      })
      await commitTransaction(settle)
    } catch (error) {
      await killTransaction(settle)
      throw error
    }
    expect((await adding!).status).toBe(200)
    expect(await lines(created.id)).toEqual([
      { product: ids.guia, quantity: 1 },
      { product: ids.ervas, quantity: 1 },
    ])
  }, 30_000)
})

describe('a trava das edições vale como a regra de acesso do plugin (segredo OU dono)', () => {
  /** O lado do pagamento segura a linha, o "Adicionar" chega e espera; a subtração é gravada. */
  async function raceAdd(cartID: number, makeReq: () => Promise<PayloadRequest>) {
    const addItem = (payload.collections.carts.config.endpoints || []).find(
      (e) => e.path === '/:id/add-item' && e.method === 'post',
    )!
    const settle = await createLocalReq({}, payload)
    await initTransaction(settle)
    let adding: Promise<Response>
    try {
      await lockCart(settle, cartID)
      adding = Promise.resolve(addItem.handler(await makeReq()))
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cartID } },
        data: { items: [{ id: rowID(), product: ids.guia, quantity: 1 }] },
        req: settle,
      })
      await commitTransaction(settle)
    } catch (error) {
      await killTransaction(settle)
      throw error
    }
    expect((await adding!).status).toBe(200)
    expect(await lines(cartID)).toEqual([
      { product: ids.guia, quantity: 1 },
      { product: ids.ervas, quantity: 1 },
    ])
  }
  const twoLines = () => [
    { product: ids.vela, quantity: 1 },
    { product: ids.guia, quantity: 1 },
  ]

  test('dono logado com um segredo antigo de convidado no corpo → a trava vale pelo dono', async () => {
    const owned = await payload.create({
      collection: 'carts',
      data: { customer: customer.id, items: twoLines(), currency: 'BRL' },
    })
    await raceAdd(owned.id, async () => {
      const req = await createLocalReq({ user: customer }, payload)
      req.payloadAPI = 'REST'
      return Object.assign(req, {
        routeParams: { id: String(owned.id) },
        data: { item: { product: ids.ervas }, quantity: 1, secret: 'segredo-antigo-do-convidado' },
      })
    })
  }, 30_000)

  test('convidado pelo pedido REST de verdade (JSON no corpo, sem dados lidos) → a trava vale, e o plugin ainda lê o corpo', async () => {
    const created = await payload.create({
      collection: 'carts',
      data: { items: twoLines(), currency: 'BRL' },
    })
    const secret = (await cartNow(created.id))!.secret!
    await raceAdd(created.id, async () => {
      const request = new Request(`http://localhost:3000/api/carts/${created.id}/add-item`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ item: { product: ids.ervas }, quantity: 1, secret }),
      })
      const req = await createLocalReq({ req: request as never }, payload)
      req.payloadAPI = 'REST'
      req.routeParams = { id: String(created.id) }
      expect(req.data).toBeUndefined()
      return req
    })
  }, 30_000)

  test('segredo vazio no corpo e o certo no cabeçalho → a trava vale pelo cabeçalho', async () => {
    const created = await payload.create({
      collection: 'carts',
      data: { items: twoLines(), currency: 'BRL' },
    })
    const secret = (await cartNow(created.id))!.secret!
    await raceAdd(created.id, async () => {
      const req = await createLocalReq({}, payload)
      req.payloadAPI = 'REST'
      req.headers = new Headers({ 'x-cart-secret': secret })
      return Object.assign(req, {
        routeParams: { id: String(created.id) },
        data: { item: { product: ids.ervas }, quantity: 1, secret: '' },
      })
    })
  }, 30_000)
})

describe('a trava das edições só para quem pode editar o carrinho', () => {
  test('"Adicionar" de quem não é dono do carrinho → 404 sem esperar a linha travada', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: customer.id, items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
    })
    const stranger = await payload.create({
      collection: 'users',
      data: {
        email: `estranho-${Date.now()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })
    const addItem = (payload.collections.carts.config.endpoints || []).find(
      (e) => e.path === '/:id/add-item' && e.method === 'post',
    )!
    const held = await createLocalReq({}, payload)
    await initTransaction(held)
    let status: number | undefined
    try {
      await lockCart(held, cart.id)
      const req: PayloadRequest = await createLocalReq({ user: stranger }, payload)
      req.payloadAPI = 'REST'
      Object.assign(req, {
        routeParams: { id: String(cart.id) },
        data: { item: { product: ids.guia }, quantity: 1 },
      })
      // O plugin recusa lançando o erro do Payload (404), que a rota REST vira resposta.
      void Promise.resolve(addItem.handler(req)).then(
        (res) => (status = res.status),
        (error: { status?: number }) => (status = error.status ?? -1),
      )
      // Responde com a linha ainda travada: nunca esperou por ela.
      await vi.waitFor(() => expect(status).toBeDefined(), { timeout: 5_000, interval: 20 })
    } finally {
      await commitTransaction(held)
    }
    expect(status).toBe(404)
  }, 30_000)
})

describe('cobrança dupla com o carrinho parcial', () => {
  test('2 Pix gerados antes de qualquer pagamento, o 1º deixa sobra no carrinho → o 2º é "pagamento em dobro" e não subtrai de novo', async () => {
    const a = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    const b = await paidPix([], [{ product: ids.vela, quantity: 1 }], a.cart)
    await notify(a.paymentId)
    const error = vi.spyOn(payload.logger, 'error')
    await notify(b.paymentId)
    expect((await orderOf(b.tx))[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Possível cobrança dupla: reembolsar' }),
    )
    expect(await lines(a.cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  // Revisão de pagamento (07/12/2026): o "em dobro" é pela versão, não pelo relógio. Um cartão
  // antigo aprovado tarde (em dobro, sem subir a versão) não pode marcar como em dobro a compra
  // legítima da sobra, criada depois da última compra normal.
  test('cartão antigo aprovado tarde (em dobro) e depois a compra da sobra → a da sobra é normal; o carrinho fica comprado', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        items: [
          { product: ids.vela, quantity: 1 },
          { product: ids.guia, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const late = await paidPix([], [{ product: ids.vela, quantity: 1 }], cart)
    const a = await paidPix([], [{ product: ids.vela, quantity: 1 }], cart)
    await notify(a.paymentId)
    const t = await paidPix([], [{ product: ids.guia, quantity: 1 }], cart)
    await notify(late.paymentId)
    expect((await orderOf(late.tx))[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    await notify(t.paymentId)
    expect((await orderOf(t.tx))[0]!.stockIssue ?? null).toBeNull()
    expect((await cartNow(cart.id))?.purchasedAt).toBeTruthy()
  })

  test('Pix gerado depois de o 1º virar pedido (compra nova do que sobrou) → pedido normal, sem alerta; o carrinho fica comprado', async () => {
    const a = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(a.paymentId)
    const b = await paidPix([], [{ product: ids.guia, quantity: 1 }], a.cart)
    const error = vi.spyOn(payload.logger, 'error')
    await notify(b.paymentId)
    expect((await orderOf(b.tx))[0]!.stockIssue ?? null).toBeNull()
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Possível cobrança dupla: reembolsar' }),
    )
    expect((await cartNow(a.cart.id))?.purchasedAt).toBeTruthy()
  })
})

/**
 * A versão do carrinho (decisão do dono, 07/12/2026): sobe em todo pagamento normal que vira
 * pedido, na mesma transação, mesmo sem nada a tirar do carrinho; o pagamento em dobro não a
 * muda. Nulo vale 0 (carrinho de antes da regra). A tentativa nova é recusada se um pagamento
 * aprovado tem a versão de agora (aprovado sem passar pela liquidação).
 */
describe('versão do carrinho', () => {
  const version = async (id: number) => (await cartNow(id))?.checkoutVersion ?? null

  test('pagamento com sobra → a versão sobe de nula (0) para 1', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    expect(await version(cart.id)).toBeNull()
    await notify(paymentId)
    expect(await version(cart.id)).toBe(1)
  })

  test('pagamento que compra o carrinho inteiro → a versão também sobe', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 1 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    expect(await version(cart.id)).toBe(1)
  })

  test('pagamento cujo item já tinha saído do carrinho (nada a tirar) → a versão sobe mesmo assim; o carrinho fica como estava', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.guia, quantity: 1 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    expect(await version(cart.id)).toBe(1)
    expect(await lines(cart.id)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('o mesmo pagamento 2 vezes → a versão sobe uma vez', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    await notify(paymentId)
    expect(await version(cart.id)).toBe(1)
  })

  test('pagamento em dobro → a versão não muda', async () => {
    const a = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    const b = await paidPix([], [{ product: ids.vela, quantity: 1 }], a.cart)
    await notify(a.paymentId)
    await notify(b.paymentId)
    expect(await version(a.cart.id)).toBe(1)
  })
})
