// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import * as route from '@/app/(app)/checkout/tentativa/route'
import type { Cart, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * G10a-2 (decisões do dono de 06 e 07/12/2026): o "Conferir" da tela, depois de um "Pagar"
 * sem resposta, pergunta pelo código do clique (`POST /checkout/tentativa`). A tentativa
 * daquele clique → a referência dela (a tela acompanha pelo estado da compra); a marca de
 * "em andamento" daquele clique, válida → "processando"; senão, "nenhuma". Uma tentativa de
 * outro clique (uma recusa de antes) nunca responde pelo clique de agora. Mesmo acesso da
 * rota do Pix aberto: convidado pelo segredo, conta pelo dono logado; senão 404.
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let productID: number
let owner: User
let ownerToken: string
let otherToken: string
const PASSWORD = 'senha-de-teste'

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto da tentativa')
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela da tentativa ${stamp}`,
        slug: `vela-da-tentativa-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
  const user = async (name: string) => {
    const email = `tentativa-${name}-${stamp}@exemplo.com.br`
    const doc = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
    })
    const { token } = await payload.login({
      collection: 'users',
      data: { email, password: PASSWORD },
    })
    return { doc, token: token! }
  }
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  await payload.create({
    collection: 'users',
    data: {
      email: `tentativa-admin-${stamp}@exemplo.com.br`,
      password: PASSWORD,
      roles: ['admin'],
    },
  })
  ;({ doc: owner, token: ownerToken } = await user('dono'))
  otherToken = (await user('outro')).token
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  route.POST(
    new Request('http://localhost/checkout/tentativa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

/** Um carrinho de convidado (com o segredo) ou de conta. */
async function newCart(customer?: User) {
  const cart = await payload.create({
    collection: 'carts',
    data: {
      items: [{ product: productID, quantity: 1 }],
      currency: 'BRL',
      ...(customer ? { customer: customer.id } : {}),
    },
  })
  const secret = customer
    ? undefined
    : (cart.secret ??
      (await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: cart.id } } }))
        ?.secret ??
      undefined)
  return { cart, secret }
}

/** Uma tentativa do carrinho, como o `initiatePayment` grava, com o código do clique. */
async function attempt(
  cart: Cart,
  click: string,
  status: 'pending' | 'succeeded' | 'failed' = 'pending',
  /** A versão do carrinho em que nasceu e, paga, se o pedido dela é um pagamento em dobro. */
  opts: { cartVersion?: number; double?: boolean } = {},
) {
  const reference = crypto.randomUUID()
  const order =
    status === 'succeeded' && opts.cartVersion !== undefined
      ? await payload.create({
          collection: 'orders',
          data: {
            amount: 5000,
            currency: 'BRL',
            customerEmail: 'cliente@exemplo.com.br',
            status: 'processing',
            ...(opts.double ? { stockIssue: 'pagamento em dobro — reembolsar' as const } : {}),
          },
        })
      : undefined
  await payload.create({
    collection: 'transactions',
    data: {
      ...(opts.cartVersion !== undefined ? { cartVersion: opts.cartVersion } : {}),
      ...(order ? { order: order.id } : {}),
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000,
      currency: 'BRL',
      cart: cart.id,
      paymentMethod: 'mercadopago',
      status,
      mercadopago: { reference, paymentMethodId: 'master' },
      checkoutClick: click,
    },
  })
  return reference
}

const setMark = (cart: Cart, click: string, untilMs: number) =>
  payload.db.updateOne({
    collection: 'carts',
    where: { id: { equals: cart.id } },
    data: { checkoutInFlight: { click, until: new Date(untilMs).toISOString() } },
  })

const answer = async (response: Response) => ({
  status: response.status,
  cache: response.headers.get('Cache-Control'),
  body: response.status === 200 ? await response.json() : await response.text(),
})

describe('POST /checkout/tentativa', () => {
  test('a tentativa do clique → só a referência dela, sem cache (nada do pagador nem do cartão)', async () => {
    const { cart, secret } = await newCart()
    const click = crypto.randomUUID()
    const reference = await attempt(cart, click)
    expect(await answer(await post({ cartID: cart.id, secret, click }))).toEqual({
      status: 200,
      cache: 'no-store',
      body: { estado: 'encontrada', reference },
    })
  })

  test('só a tentativa de outro clique (uma recusa de antes) → "nenhuma": nunca responde pelo clique de agora', async () => {
    const { cart, secret } = await newCart()
    await attempt(cart, crypto.randomUUID())
    const response = await post({ cartID: cart.id, secret, click: crypto.randomUUID() })
    expect(await answer(response)).toEqual({
      status: 200,
      cache: 'no-store',
      body: { estado: 'nenhuma' },
    })
  })

  test('a tentativa com o mesmo código em outro carrinho não conta', async () => {
    const { cart, secret } = await newCart()
    const other = await newCart()
    const click = crypto.randomUUID()
    await attempt(other.cart, click)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado: 'nenhuma',
    })
  })

  // Decisão do dono (07/12/2026): carrinho já pago (ex.: Pix aprovado) nunca recebe "não
  // encontramos": a tela vai à Confirmação do pedido pago.
  test('carrinho já pago por outra tentativa → "comprado" com a referência da tentativa paga, também com o cartão deste clique já recusado', async () => {
    const { cart, secret } = await newCart()
    const paid = await attempt(cart, crypto.randomUUID(), 'succeeded')
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    // O cartão deste clique já recusado (fechado sem cobrança) não passa à frente do carrinho pago.
    const click = crypto.randomUUID()
    await attempt(cart, click, 'failed')
    expect(await answer(await post({ cartID: cart.id, secret, click }))).toEqual({
      status: 200,
      cache: 'no-store',
      body: { estado: 'comprado', reference: paid },
    })
  })

  // /code-review do G10a-2b: o clique de agora vem antes. Um cartão deste clique ainda em
  // cobrança nunca é escondido atrás da Confirmação de outra tentativa.
  test('carrinho já pago, mas com a tentativa deste clique ou a marca dele valendo → a deste clique ("encontrada" / "processando"), não "comprado"', async () => {
    const { cart, secret } = await newCart()
    await attempt(cart, crypto.randomUUID(), 'succeeded')
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    const click = crypto.randomUUID()
    const mine = await attempt(cart, click)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado: 'encontrada',
      reference: mine,
    })
    const marked = crypto.randomUUID()
    await setMark(cart, marked, Date.now() + 60_000)
    expect((await answer(await post({ cartID: cart.id, secret, click: marked }))).body).toEqual({
      estado: 'processando',
    })
  })

  // Carrinho parcial (dono, 07/12/2026): várias compras normais no mesmo carrinho; a que o
  // comprou é a da última versão (a versão sobe a cada pedido normal), nunca a em dobro.
  test('compra parcial antes e a da sobra fechou o carrinho → "comprado" com a da sobra, não a mais antiga nem a em dobro', async () => {
    const { cart, secret } = await newCart()
    const partial = await attempt(cart, crypto.randomUUID(), 'succeeded', { cartVersion: 0 })
    await attempt(cart, crypto.randomUUID(), 'succeeded', { cartVersion: 1, double: true })
    const last = await attempt(cart, crypto.randomUUID(), 'succeeded', { cartVersion: 1 })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString(), checkoutVersion: 2 },
    })
    expect(partial).not.toBe(last)
    expect(
      (await answer(await post({ cartID: cart.id, secret, click: crypto.randomUUID() }))).body,
    ).toEqual({ estado: 'comprado', reference: last })
  })

  test('duas tentativas pagas (a 2ª, pagamento em dobro) → "comprado" com a 1ª, a que comprou o carrinho', async () => {
    const { cart, secret } = await newCart()
    const first = await attempt(cart, crypto.randomUUID(), 'succeeded')
    await attempt(cart, crypto.randomUUID(), 'succeeded')
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(
      (await answer(await post({ cartID: cart.id, secret, click: crypto.randomUUID() }))).body,
    ).toEqual({ estado: 'comprado', reference: first })
  })

  test('duas tentativas pagas criadas no mesmo instante → "comprado" com a de menor id (ordem sempre a mesma)', async () => {
    const { cart, secret } = await newCart()
    const first = await attempt(cart, crypto.randomUUID(), 'succeeded')
    await attempt(cart, crypto.randomUUID(), 'succeeded')
    const same = new Date().toISOString()
    await payload.db.updateMany({
      collection: 'transactions',
      where: { cart: { equals: cart.id } },
      data: { createdAt: same },
    })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: same },
    })
    expect(
      (await answer(await post({ cartID: cart.id, secret, click: crypto.randomUUID() }))).body,
    ).toEqual({ estado: 'comprado', reference: first })
  })

  test('marca válida do clique, sem tentativa ainda → "processando"', async () => {
    const { cart, secret } = await newCart()
    const click = crypto.randomUUID()
    await setMark(cart, click, Date.now() + 60_000)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado: 'processando',
    })
  })

  test('a tentativa vale mais que a marca: com as duas, "encontrada"', async () => {
    const { cart, secret } = await newCart()
    const click = crypto.randomUUID()
    await setMark(cart, click, Date.now() + 60_000)
    const reference = await attempt(cart, click)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado: 'encontrada',
      reference,
    })
  })

  test.each([
    ['vencida', (click: string) => ({ click, until: Date.now() - 1_000 })],
    ['de outro clique', () => ({ click: crypto.randomUUID(), until: Date.now() + 60_000 })],
  ])('marca %s → "nenhuma"', async (_, mark) => {
    const { cart, secret } = await newCart()
    const click = crypto.randomUUID()
    const { click: marked, until } = mark(click)
    await setMark(cart, marked, until)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado: 'nenhuma',
    })
  })

  test('convidado com o segredo errado, ou o segredo de outro carrinho → 404', async () => {
    const { cart } = await newCart()
    const other = await newCart()
    const click = crypto.randomUUID()
    await attempt(cart, click)
    for (const secret of ['segredo-errado', other.secret]) {
      expect((await answer(await post({ cartID: cart.id, secret, click }))).status).toBe(404)
    }
  })

  test('carrinho de conta: o dono logado → a tentativa; outra conta ou sem login → 404', async () => {
    const { cart } = await newCart(owner)
    const click = crypto.randomUUID()
    const reference = await attempt(cart, click)
    const as = (token?: string) =>
      post({ cartID: cart.id, click }, token ? { Authorization: `JWT ${token}` } : {})
    expect((await answer(await as(ownerToken))).body).toEqual({ estado: 'encontrada', reference })
    expect((await answer(await as(otherToken))).status).toBe(404)
    expect((await answer(await as())).status).toBe(404)
  })

  test.each([
    ['código fora do formato', { click: 'abc' }],
    ['sem código', { click: undefined }],
    ['cartID que não é número', { cartID: 'x' }],
  ])('%s → 400, sem cache', async (_, change) => {
    const { cart, secret } = await newCart()
    const response = await post({ cartID: cart.id, secret, click: crypto.randomUUID(), ...change })
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  test('corpo que não é JSON, ou acima de 16 KB → 400', async () => {
    expect((await post('{quebrado')).status).toBe(400)
    const { cart, secret } = await newCart()
    const big = { cartID: cart.id, secret, click: crypto.randomUUID(), extra: 'x'.repeat(17_000) }
    expect((await post(big)).status).toBe(400)
  })
})
