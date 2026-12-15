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
import { runOtherPixJobs } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/**
 * A foto da compra (D-0049, que trocou a D-0017 e a D-0018): a tentativa guarda o que foi pago.
 * Quando ela vira pedido, o carrinho inteiro vira comprado, como no plugin, e o que entrou nele
 * depois da foto passa para um carrinho novo da mesma conta. Uma vez só, na mesma transação do
 * banco do pedido, com a linha do carrinho travada; as edições do cliente (as rotas de item do
 * plugin) travam a mesma linha antes de ler, e carrinho já comprado não aceita edição.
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
  // Só o pagamento da loja no ar confere a conta (account.ts): aqui, nunca.
  async getAccount() {
    throw new Error('não usado aqui')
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

/** Uma conta de cliente nova: cada teste vê só os carrinhos dela. */
const newCustomer = () =>
  payload.create({
    collection: 'users',
    data: {
      email: `consumo-${Date.now()}-${Math.random()}@exemplo.com.br`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
  })

/**
 * Carrinho de uma conta nova como está agora (`cartItems`) e um Pix pago da foto `paid`, como o
 * `initiatePayment` grava. Com `cart`, a tentativa é desse carrinho.
 */
async function paidPix(cartItems: Line[], paid: Line[], cart?: Cart) {
  const paymentId = nextId()
  const theCart =
    cart ??
    (await payload.create({
      collection: 'carts',
      data: { customer: (await newCustomer()).id, items: cartItems, currency: 'BRL' },
    }))
  const amount = paid.reduce((sum, l) => sum + 1000 * l.quantity, 0)
  const tx = await payload.create({
    collection: 'transactions',
    data: {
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
const purchased = async (id: number) => !!(await cartNow(id))?.purchasedAt
/** O id da conta dona do carrinho (o `create` devolve a conta inteira). */
const ownerOf = (cart: Cart) =>
  typeof cart.customer === 'object' ? cart.customer!.id : cart.customer!
/** Os outros carrinhos da conta dona de `cart`, ainda abertos (o da sobra). */
const leftovers = async (cart: Cart) =>
  (
    await payload.find({
      collection: 'carts',
      depth: 0,
      pagination: false,
      where: {
        and: [
          {
            customer: { equals: ownerOf(cart) },
          },
          { id: { not_equals: cart.id } },
          { purchasedAt: { exists: false } },
        ],
      },
    })
  ).docs
/** As linhas do único carrinho da sobra (falha se não há exatamente um). */
const leftoverLines = async (cart: Cart) => {
  const found = await leftovers(cart)
  expect(found).toHaveLength(1)
  return lines(found[0]!.id)
}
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

describe('pagamento: o carrinho pago vira comprado; o que entrou depois vai para um carrinho novo (D-0049)', () => {
  test('item posto depois do Pix → o pedido é o do Pix; o carrinho vira comprado e o item novo vai para um carrinho novo da conta', async () => {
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
    expect(await purchased(cart.id)).toBe(true)
    expect(await lines(cart.id)).toEqual([
      { product: ids.vela, quantity: 1 },
      { product: ids.guia, quantity: 1 },
    ])
    expect(await leftoverLines(cart)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('o carrinho da sobra é da mesma conta, em reais, com o subtotal do preço de agora e sem segredo de convidado', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    const [left] = await leftovers(cart)
    const stored = await cartNow(left!.id)
    expect(stored).toMatchObject({ customer: ownerOf(cart), currency: 'BRL', subtotal: 2000 })
    expect(stored?.secret ?? null).toBeNull()
  })

  test('a conta acha o carrinho da sobra: o carrinho dela (o que o provider do plugin abre) é só o aberto', async () => {
    const { cart, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    const [left] = await leftovers(cart)
    const owner = await payload.findByID({
      collection: 'users',
      id: ownerOf(cart),
      depth: 0,
    })
    expect(owner.cart?.docs).toEqual([left!.id])
  })

  test('conta com 2 carrinhos abertos (corrida entre aparelhos) → o carrinho dela é o mais novo primeiro', async () => {
    const owner = await newCustomer()
    const older = await payload.create({
      collection: 'carts',
      data: { customer: owner.id, items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
    })
    const newer = await payload.create({
      collection: 'carts',
      data: { customer: owner.id, items: [{ product: ids.guia, quantity: 1 }], currency: 'BRL' },
    })
    const found = await payload.findByID({ collection: 'users', id: owner.id, depth: 0 })
    expect(found.cart?.docs).toEqual([newer.id, older.id])
  })

  test('mais unidades depois do Pix (pagou 2, o carrinho tem 3) → 1 vai para o carrinho novo', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 2 }],
    )
    await notify(paymentId)
    expect(await purchased(cart.id)).toBe(true)
    expect(await leftoverLines(cart)).toEqual([{ product: ids.vela, quantity: 1 }])
  })

  test('diminuiu depois do Pix (pagou 3, o carrinho tem 1) → o pedido sai com 3; só o outro item vai para o carrinho novo', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect((await orderOf(tx))[0]!.items!.map((i) => i.quantity)).toEqual([3])
    expect(await leftoverLines(cart)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('diminuiu a única linha (pagou 3, o carrinho tem 1) → nada sobra: comprado, sem carrinho novo', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 1 }],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect(await purchased(cart.id)).toBe(true)
    expect(await leftovers(cart)).toEqual([])
  })

  test('tirou um item depois do Pix → ele vai no pedido (foi pago); só o que não foi pago vai para o carrinho novo', async () => {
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
    expect(await leftoverLines(cart)).toEqual([{ product: ids.ervas, quantity: 2 }])
  })

  test('duas linhas do mesmo item (o "Desfazer") somam o pago: pagou 3 em 2 + 1 → só o outro item sobra', async () => {
    const { cart, paymentId } = await paidPix(
      [
        { product: ids.vela, quantity: 2 },
        { product: ids.guia, quantity: 1 },
        { product: ids.vela, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 3 }],
    )
    await notify(paymentId)
    expect(await leftoverLines(cart)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('carrinho igual ao Pix → comprado, sem carrinho novo', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 2 }],
      [{ product: ids.vela, quantity: 2 }],
    )
    await notify(paymentId)
    expect(await purchased(cart.id)).toBe(true)
    expect(await leftovers(cart)).toEqual([])
  })

  test('carrinho de convidado com sobra (só até a compra exigir conta, R1) → comprado; a sobra não tem conta onde ficar e vai para o log', async () => {
    const guest = await payload.create({
      collection: 'carts',
      data: {
        items: [
          { product: ids.vela, quantity: 1 },
          { product: ids.guia, quantity: 1 },
        ],
        currency: 'BRL',
      },
    })
    const { paymentId } = await paidPix([], [{ product: ids.vela, quantity: 1 }], guest)
    const warn = vi.spyOn(payload.logger, 'warn')
    const carts = await payload.count({ collection: 'carts' })
    await notify(paymentId)
    expect(await purchased(guest.id)).toBe(true)
    expect((await payload.count({ collection: 'carts' })).totalDocs).toBe(carts.totalDocs)
    expect(warn).toHaveBeenCalledWith({
      msg: 'Sobra de carrinho sem conta: não foi para um carrinho novo',
      cartID: guest.id,
    })
  })
})

describe('pagamento: acontece uma vez só', () => {
  test('o mesmo webhook 2 vezes → um carrinho novo só', async () => {
    const { cart, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await notify(paymentId)
    await notify(paymentId)
    expect(await leftoverLines(cart)).toEqual([{ product: ids.vela, quantity: 2 }])
  })

  test('o mesmo pagamento por 2 caminhos ao mesmo tempo (webhook duplicado, reconciliação) → um pedido e um carrinho novo', async () => {
    const { cart, tx, paymentId } = await paidPix(
      [{ product: ids.vela, quantity: 3 }],
      [{ product: ids.vela, quantity: 1 }],
    )
    await Promise.all([notify(paymentId), notify(paymentId), notify(paymentId)])
    expect(await leftoverLines(cart)).toEqual([{ product: ids.vela, quantity: 2 }])
    expect(await orderOf(tx)).toHaveLength(1)
  })
})

/** A rota de item do plugin (`/:id/add-item` e as outras), já com a trava da loja. */
const cartRoute = (path: string) =>
  (payload.collections.carts.config.endpoints || []).find(
    (e) => e.path === path && e.method === 'post',
  )!

/** Pedido REST de uma rota de item, do dono logado (`user`) ou do convidado (`secret`). */
async function itemRequest(
  cartID: number,
  who: { user: User } | { secret: string },
  data: Record<string, unknown> = { item: { product: ids.ervas }, quantity: 1 },
) {
  const req: PayloadRequest = await createLocalReq('user' in who ? { user: who.user } : {}, payload)
  req.payloadAPI = 'REST'
  return Object.assign(req, {
    routeParams: { id: String(cartID) },
    data: 'secret' in who ? { ...data, secret: who.secret } : data,
  })
}

describe('pagamento × edição do cliente ao mesmo tempo', () => {
  test('a edição do cliente segura a linha do carrinho → o pagamento espera e compra o carrinho já editado; o que entrou vai para o carrinho novo', async () => {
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
    expect(await purchased(cart.id)).toBe(true)
    expect(await leftoverLines(cart)).toEqual([{ product: ids.guia, quantity: 1 }])
  }, 30_000)

  test('o pagamento segura a linha do carrinho → o "Adicionar" do cliente espera e é recusado: o carrinho foi comprado', async () => {
    const owner = await newCustomer()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: owner.id,
        items: [{ product: ids.vela, quantity: 1 }],
        currency: 'BRL',
      },
    })
    // O lado do pagamento: a linha travada e a compra gravada antes do commit.
    const settle = await createLocalReq({}, payload)
    await initTransaction(settle)
    let adding: Promise<Response>
    try {
      await lockCart(settle, cart.id)
      adding = Promise.resolve(
        cartRoute('/:id/add-item').handler(await itemRequest(cart.id, { user: owner })),
      )
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: { purchasedAt: new Date().toISOString() },
        req: settle,
      })
      await commitTransaction(settle)
    } catch (error) {
      await killTransaction(settle)
      throw error
    }
    const response = await adding!
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      success: false,
      message: 'Este carrinho já foi comprado.',
    })
    expect(await lines(cart.id)).toEqual([{ product: ids.vela, quantity: 1 }])
  }, 30_000)

  test('o mesmo com o convidado (o segredo no corpo, como o provider do plugin manda) → recusado', async () => {
    const created = await payload.create({
      collection: 'carts',
      data: { items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
    })
    const secret = (await cartNow(created.id))!.secret!
    const settle = await createLocalReq({}, payload)
    await initTransaction(settle)
    let adding: Promise<Response>
    try {
      await lockCart(settle, created.id)
      adding = Promise.resolve(
        cartRoute('/:id/add-item').handler(await itemRequest(created.id, { secret })),
      )
      await vi.waitFor(async () => expect(await waitingLocks()).toBeGreaterThan(0), {
        timeout: 15_000,
        interval: 20,
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: created.id } },
        data: { purchasedAt: new Date().toISOString() },
        req: settle,
      })
      await commitTransaction(settle)
    } catch (error) {
      await killTransaction(settle)
      throw error
    }
    expect((await adding!).status).toBe(409)
    expect(await lines(created.id)).toEqual([{ product: ids.vela, quantity: 1 }])
  }, 30_000)
})

describe('carrinho já comprado não aceita edição', () => {
  // Cada rota de item do plugin, com o corpo que ela pede.
  const routes: [string, (cart: Cart) => Record<string, unknown>][] = [
    ['/:id/add-item', () => ({ item: { product: ids.guia }, quantity: 1 })],
    ['/:id/remove-item', (cart) => ({ itemID: cart.items![0]!.id })],
    ['/:id/update-item', (cart) => ({ itemID: cart.items![0]!.id, quantity: 5 })],
    ['/:id/clear', () => ({})],
  ]
  test.each(routes)(
    '%s no carrinho comprado → 409 "já comprado", nada muda',
    async (path, body) => {
      const owner = await newCustomer()
      const cart = await payload.create({
        collection: 'carts',
        data: { customer: owner.id, items: [{ product: ids.vela, quantity: 2 }], currency: 'BRL' },
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: { purchasedAt: new Date().toISOString() },
      })
      const response = await cartRoute(path).handler(
        await itemRequest(cart.id, { user: owner }, body(cart)),
      )
      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({
        success: false,
        message: 'Este carrinho já foi comprado.',
      })
      expect(await lines(cart.id)).toEqual([{ product: ids.vela, quantity: 2 }])
    },
  )
})

describe('carrinho que some entre a leitura e a trava', () => {
  afterEach(() => vi.restoreAllMocks())

  // `lockCart` devolve null para o comprado e para o que não existe: só o comprado é "já
  // comprado"; o apagado no meio segue para o plugin, que responde como a qualquer id que
  // não existe (revisão do passo 1.1).
  test('apagado depois de a trava conferir o dono → a resposta do plugin, nunca "já comprado"', async () => {
    const owner = await newCustomer()
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: owner.id, items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
    })
    const findOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementationOnce(async (args) => {
      const found = await findOne(args)
      await payload.db.deleteOne({ collection: 'carts', where: { id: { equals: cart.id } } })
      return found
    })
    // O plugin lança o `NotFound` do Payload, que a API REST responde com 404.
    await expect(
      cartRoute('/:id/add-item').handler(await itemRequest(cart.id, { user: owner })),
    ).rejects.toMatchObject({ status: 404 })
  })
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

describe('cobrança dupla', () => {
  test('2 Pix gerados antes de qualquer pagamento, o 1º compra o carrinho → o 2º é "pagamento em dobro": sem estoque e sem 2º carrinho de sobra', async () => {
    const a = await paidPix(
      [
        { product: ids.vela, quantity: 1 },
        { product: ids.guia, quantity: 1 },
      ],
      [{ product: ids.vela, quantity: 1 }],
    )
    const b = await paidPix([], [{ product: ids.vela, quantity: 1 }], a.cart)
    const stock = async () =>
      (await payload.findByID({ collection: 'products', id: ids.vela, depth: 0 })).inventory
    const before = await stock()
    const error = vi.spyOn(payload.logger, 'error')
    // O webhook do 1º tenta cancelar o 2º Pix aberto do carrinho (P-1127): o MP recusa, a
    // releitura o mostra pago, e ele vira o pedido em dobro ali mesmo. O webhook dele chega
    // depois e não muda nada.
    await notify(a.paymentId)
    await notify(b.paymentId)
    expect((await orderOf(b.tx))[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    expect(await orderOf(b.tx)).toHaveLength(1)
    expect(await stock()).toBe(before! - 1) // só o 1º baixa o estoque
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Possível cobrança dupla: reembolsar',
        firstOrderID: (await orderOf(a.tx))[0]!.id,
        firstPaymentId: a.paymentId,
      }),
    )
    expect(await leftoverLines(a.cart)).toEqual([{ product: ids.guia, quantity: 1 }])
  })

  test('cartão antigo aprovado tarde no carrinho comprado (em dobro) e depois a compra da sobra no carrinho novo → a da sobra é normal', async () => {
    const owner = await newCustomer()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: owner.id,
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
    const [left] = await leftovers(cart)
    const t = await paidPix([], [{ product: ids.guia, quantity: 1 }], left as Cart)
    await notify(late.paymentId)
    expect((await orderOf(late.tx))[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    const error = vi.spyOn(payload.logger, 'error')
    await notify(t.paymentId)
    expect((await orderOf(t.tx))[0]!.stockIssue ?? null).toBeNull()
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Possível cobrança dupla: reembolsar' }),
    )
    expect(await purchased(left!.id)).toBe(true)
  })

  test('3 pagamentos do mesmo carrinho → o alerta do 3º aponta a compra que vale, nunca o outro em dobro (mesmo criado antes)', async () => {
    const owner = await newCustomer()
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: owner.id, items: [{ product: ids.vela, quantity: 1 }], currency: 'BRL' },
    })
    // O em dobro nasce antes da compra que vale: a mais antiga não é a resposta. A fila, depois
    // do webhook de `a`, tenta cancelar o Pix `b` (P-1127), que já estava pago e vira o pedido em
    // dobro ali.
    const b = await paidPix([], [{ product: ids.vela, quantity: 1 }], cart)
    const a = await paidPix([], [{ product: ids.vela, quantity: 1 }], cart)
    await notify(a.paymentId)
    await runOtherPixJobs(payload, gateway)
    expect((await orderOf(b.tx))[0]!.stockIssue).toBe('pagamento em dobro — reembolsar')
    // O 3º nasce depois da compra: não estava aberto quando `a` foi pago.
    const c = await paidPix([], [{ product: ids.vela, quantity: 1 }], cart)
    const error = vi.spyOn(payload.logger, 'error')
    await notify(c.paymentId)
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Possível cobrança dupla: reembolsar',
        firstOrderID: (await orderOf(a.tx))[0]!.id,
        firstPaymentId: a.paymentId,
      }),
    )
  })
})
