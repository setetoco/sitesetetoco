import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { refuseMergeWithPayment } from '@/collections/Carts/refuseMergeWithPayment'
import config from '@/payload.config'
import type { Cart, Transaction, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Login com carrinho de convidado (endpoint `/:id/merge` do plugin): carrinho de
 * convidado com qualquer transação, ou já comprado, não é juntado ao da conta (409 em
 * pt-BR, sem chamar o plugin): o Pix gerado como convidado continua ligado só à compra
 * dele. Sem transação, a mescla do plugin segue como sempre.
 */
let payload: Payload
const startedAt = new Date()
let productID: number
const REFUSED = 'Este carrinho tem um pagamento registrado e não foi juntado ao da sua conta.'
const UNREADABLE = 'Não foi possível ler os dados do carrinho.'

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
        ...shippingData(),
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: 2000,
      },
    })
  ).id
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

/** Tentativa de pagamento do carrinho (Pix com QR mostrado, por padrão). */
const transactionOn = (cartID: number, status: Transaction['status'] = 'pending') =>
  payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 4000,
      currency: 'BRL',
      cart: cartID,
      items: [{ product: productID, quantity: 2, title: 'Defumador', unitPrice: 2000 }],
      paymentMethod: 'mercadopago',
      status,
      mercadopago: {
        paymentId: String(Date.now()),
        paymentMethodId: 'pix',
        reference: crypto.randomUUID(),
      },
    },
  })

const mergeEndpoint = () =>
  (payload.collections.carts.config.endpoints || []).find(
    (e) => e.path === '/:id/merge' && e.method === 'post',
  )!

/** POST /api/carts/:id/merge como o provider do navegador faz no login (dados já lidos). */
async function merge(user: User, target: Cart, source: Cart, secret: string | null | undefined) {
  const req = Object.assign(await createLocalReq({ user }, payload), {
    routeParams: { id: String(target.id) },
    data: { sourceCartID: source.id, sourceSecret: secret },
  })
  return answer(await mergeEndpoint().handler(req))
}

/** Idem, com o corpo cru do POST (sem `req.data`): o envelope precisa lê-lo sem consumi-lo. */
async function mergeByRequest(user: User, target: Cart, body: string) {
  const request = new Request(`http://localhost:3000/api/carts/${target.id}/merge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
  const req = await createLocalReq({ req: request as never, user }, payload)
  req.routeParams = { id: String(target.id) }
  expect(req.data).toBeUndefined()
  return answer(await mergeEndpoint().handler(req))
}

const answer = async (res: Response) => ({
  status: res.status,
  body: (await res.json()) as { success?: boolean; message?: string },
})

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

/** Cliente com carrinho na conta (1 item) e carrinho de convidado (2 itens). */
async function scenario(guestData: Partial<Cart> = {}, accountData: Partial<Cart> = {}) {
  const user = await customer()
  const account = await cart({
    customer: user.id,
    items: [{ product: productID, quantity: 1 }],
    ...accountData,
  })
  const guest = await cart(guestData)
  return { user, account, guest, secret: await secretOf(guest) }
}

/** Nada mudou: itens da conta iguais, convidado existe e a transação continua nele. */
async function untouched(account: Cart, guest: Cart, tx?: Transaction) {
  expect(await itemsOf(account.id)).toEqual([[productID, 1]])
  expect(await cartExists(guest.id)).toBe(true)
  if (tx) expect(await cartOf(tx.id)).toBe(guest.id)
}

describe('mescla do carrinho de convidado no login', () => {
  test.each([['pending'], ['failed']] as const)(
    'carrinho de convidado com transação %s → 409 em pt-BR, nada muda nos dois carrinhos',
    async (status) => {
      const { user, account, guest, secret } = await scenario()
      const tx = await transactionOn(guest.id, status)
      expect(await merge(user, account, guest, secret)).toEqual({
        status: 409,
        body: { success: false, message: REFUSED },
      })
      await untouched(account, guest, tx)
    },
  )

  // Carrinho com histórico (D-0049): tentativas só encerradas (cancelada, vencida) não cobram
  // mais; o carrinho entra na conta como qualquer carrinho aberto. Pagamento que ainda pode
  // cobrar (pendente, em processamento ou `failed`) continua recusando a junção.
  test('carrinho de convidado com tentativas encerradas (cancelada e vencida) → os itens entram na conta; o convidado fica vazio, com o histórico', async () => {
    const { user, account, guest, secret } = await scenario()
    const cancelled = await transactionOn(guest.id, 'cancelled')
    const expired = await transactionOn(guest.id, 'expired')
    expect(await merge(user, account, guest, secret)).toMatchObject({
      status: 200,
      body: { success: true },
    })
    expect(await itemsOf(account.id)).toEqual([[productID, 3]])
    expect(await cartExists(guest.id)).toBe(true)
    expect(await itemsOf(guest.id)).toEqual([])
    expect(await cartOf(cancelled.id)).toBe(guest.id)
    expect(await cartOf(expired.id)).toBe(guest.id)
  })

  test.each([['pending'], ['processing'], ['failed']] as const)(
    'tentativa encerrada e outra %s (ainda pode cobrar) → 409, nada muda',
    async (status) => {
      const { user, account, guest, secret } = await scenario()
      await transactionOn(guest.id, 'cancelled')
      const open = await transactionOn(guest.id, status)
      expect(await merge(user, account, guest, secret)).toMatchObject({ status: 409 })
      await untouched(account, guest, open)
    },
  )

  // D-0049: a liquidação marca o carrinho comprado na mesma transação em que a tentativa vira
  // paga. Tentativa paga num carrinho aberto é estado que não deveria existir: na dúvida, recusa
  // (juntar levaria à conta o que já foi pago).
  test('tentativa paga num carrinho de convidado não marcado como comprado → 409, nada muda', async () => {
    const { user, account, guest, secret } = await scenario()
    const paid = await transactionOn(guest.id, 'succeeded')
    expect(await merge(user, account, guest, secret)).toEqual({
      status: 409,
      body: { success: false, message: REFUSED },
    })
    await untouched(account, guest, paid)
  })

  test('carrinho de convidado já comprado → 409, nada muda', async () => {
    const { user, account, guest, secret } = await scenario({
      purchasedAt: new Date().toISOString(),
    })
    expect(await merge(user, account, guest, secret)).toMatchObject({ status: 409 })
    await untouched(account, guest)
  })

  test('carrinho da conta já comprado → 409, nada muda', async () => {
    const { user, account, guest, secret } = await scenario(
      {},
      { purchasedAt: new Date().toISOString() },
    )
    expect(await merge(user, account, guest, secret)).toMatchObject({ status: 409 })
    await untouched(account, guest)
  })

  test('sem transação no carrinho de convidado → mescla normal do plugin (itens somados, convidado apagado)', async () => {
    const { user, account, guest, secret } = await scenario()
    expect(await merge(user, account, guest, secret)).toMatchObject({
      status: 200,
      body: { success: true },
    })
    expect(await cartExists(guest.id)).toBe(false)
    expect(await itemsOf(account.id)).toEqual([[productID, 3]])
  })

  test('pelo navegador (corpo JSON do POST, sem req.data) com Pix pendente → 409, nada muda', async () => {
    const { user, account, guest, secret } = await scenario()
    const tx = await transactionOn(guest.id)
    const res = await mergeByRequest(
      user,
      account,
      JSON.stringify({ sourceCartID: guest.id, sourceSecret: secret }),
    )
    expect(res).toEqual({ status: 409, body: { success: false, message: REFUSED } })
    await untouched(account, guest, tx)
  })

  test('corpo ilegível (não é JSON) → 400 em pt-BR, sem chamar o plugin', async () => {
    const { user, account, guest } = await scenario()
    const tx = await transactionOn(guest.id)
    expect(await mergeByRequest(user, account, 'isto não é json')).toEqual({
      status: 400,
      body: { success: false, message: UNREADABLE },
    })
    await untouched(account, guest, tx)
  })

  test('segredo errado → 404 do plugin, sem revelar que há pagamento, nada muda', async () => {
    const { user, account, guest } = await scenario()
    const tx = await transactionOn(guest.id)
    const res = await merge(user, account, guest, 'segredo-errado')
    expect(res).toMatchObject({ status: 404, body: { success: false } })
    expect(res.body.message).not.toContain('pagamento')
    await untouched(account, guest, tx)
  })

  test('carrinho da conta é de outro usuário → o plugin recusa, nada muda', async () => {
    const { account, guest, secret } = await scenario()
    const intruder = await customer()
    const tx = await transactionOn(guest.id)
    const outcome = await merge(intruder, account, guest, secret).then(
      (r) => r.status,
      (error: Error) => `erro: ${error.name}`,
    )
    expect(outcome).not.toBe(200)
    await untouched(account, guest, tx)
  })
})

describe('configuração', () => {
  test('o endpoint de mescla da coleção carts é o envelope do projeto', () => {
    expect(mergeEndpoint().custom).toMatchObject({ refuseMergeWithPayment: true })
  })

  test.each([
    ['sem endpoints', false],
    [
      'sem o endpoint de mescla',
      [{ path: '/:id/add', method: 'post', handler: () => new Response() }],
    ],
  ] as const)('%s → erro na subida', (_, endpoints) => {
    expect(() => refuseMergeWithPayment(endpoints as never)).toThrow(/merge/)
  })
})
