// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/checkout/tentativa/route'
import type { Cart, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * G10a-2 (decisões do dono de 06 e 07/12/2026): o "Conferir" da tela, depois de um "Pagar"
 * sem resposta, pergunta pelo código do clique (`POST /checkout/tentativa`). A tentativa
 * daquele clique → a referência dela (a tela acompanha pelo estado da compra); o carrinho já
 * pago → a tentativa que o comprou; senão, "nenhuma" (D-0049: sem marca no carrinho, a tela
 * segue perguntando até o prazo do clique). Uma tentativa de
 * outro clique (uma recusa de antes) nunca responde pelo clique de agora. Mesmo acesso da
 * rota do Pix aberto: só a conta dona, logada; carrinho de convidado (mesmo com o segredo), de
 * outra conta: 404; sem login: 401 (P-1152, P-2074).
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
    const token = await sessionToken(payload, { email, password: PASSWORD })
    return { doc, token: token }
  }
  // O admin nasce antes da cliente.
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

/** Por padrão, como a dona do carrinho logada. */
const post = (
  body: unknown,
  headers: Record<string, string> = { Authorization: `JWT ${ownerToken}` },
) =>
  route.POST(
    new Request('http://localhost/checkout/tentativa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

/** Um carrinho de conta (por padrão, da dona) ou, com `null`, de convidado (com o segredo). */
async function newCart(customer: User | null = owner) {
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
  status: 'pending' | 'succeeded' | 'failed' | 'refunded' = 'pending',
  /** `double`: paga, com o pedido em dobro. `held`: com a marca de dinheiro sem pedido. */
  opts: { double?: boolean; held?: boolean } = {},
) {
  const reference = crypto.randomUUID()
  const order =
    status === 'succeeded'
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
      ...(order ? { order: order.id } : {}),
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000,
      currency: 'BRL',
      cart: cart.id,
      paymentMethod: 'mercadopago',
      status,
      ...(opts.held ? { paymentIssue: 'aprovado sem pedido' as const } : {}),
      mercadopago: { reference, paymentMethodId: 'master' },
      checkoutClick: click,
    },
  })
  return reference
}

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
  test('carrinho já pago, mas com a tentativa deste clique → a deste clique ("encontrada"), não "comprado"', async () => {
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
  })

  test.each([
    ['carrinho pago por outra → "comprado"', { purchased: true, held: false }, 'comprado'],
    [
      'carrinho pago por outra, e a deste clique com dinheiro sem pedido → "encontrada" (o 2º pagamento não some)',
      { purchased: true, held: true },
      'encontrada',
    ],
    ['carrinho ainda aberto → "encontrada"', { purchased: false, held: false }, 'encontrada'],
  ])('tentativa deste clique já estornada, %s', async (_name, { purchased, held }, estado) => {
    const { cart, secret } = await newCart()
    const click = crypto.randomUUID()
    const mine = await attempt(cart, click, 'refunded', { held })
    let paid: string | undefined
    if (purchased) {
      paid = await attempt(cart, crypto.randomUUID(), 'succeeded')
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: { purchasedAt: new Date().toISOString() },
      })
    }
    expect((await answer(await post({ cartID: cart.id, secret, click }))).body).toEqual({
      estado,
      reference: estado === 'comprado' ? paid : mine,
    })
  })

  // D-0049: só uma tentativa compra o carrinho; as outras pagas são em dobro, mesmo criadas antes.
  test('a em dobro foi criada antes da que comprou o carrinho → "comprado" com a que comprou, nunca a em dobro', async () => {
    const { cart, secret } = await newCart()
    await attempt(cart, crypto.randomUUID(), 'succeeded', { double: true })
    const bought = await attempt(cart, crypto.randomUUID(), 'succeeded')
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(
      (await answer(await post({ cartID: cart.id, secret, click: crypto.randomUUID() }))).body,
    ).toEqual({ estado: 'comprado', reference: bought })
  })

  test('duas tentativas pagas (a 2ª, pagamento em dobro) → "comprado" com a 1ª, a que comprou o carrinho', async () => {
    const { cart, secret } = await newCart()
    const first = await attempt(cart, crypto.randomUUID(), 'succeeded')
    await attempt(cart, crypto.randomUUID(), 'succeeded', { double: true })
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

  test('carrinho de convidado, mesmo com o segredo certo, → 404; sem login, 401', async () => {
    const { cart, secret } = await newCart(null)
    expect(secret).toBeTruthy()
    const click = crypto.randomUUID()
    await attempt(cart, click)
    expect((await answer(await post({ cartID: cart.id, secret, click }, {}))).status).toBe(401)
    expect((await answer(await post({ cartID: cart.id, secret, click }))).status).toBe(404)
  })

  test('carrinho de conta: o dono logado → a tentativa; outra conta → 404; sem login → 401', async () => {
    const { cart } = await newCart()
    const click = crypto.randomUUID()
    const reference = await attempt(cart, click)
    const as = (token?: string) =>
      post({ cartID: cart.id, click }, token ? { Authorization: `JWT ${token}` } : {})
    expect((await answer(await as(ownerToken))).body).toEqual({ estado: 'encontrada', reference })
    expect((await answer(await as(otherToken))).status).toBe(404)
    expect((await answer(await as())).status).toBe(401)
  })

  test('o banco falha ao ler a conta → 503, nunca "sem login" nem "não encontrado"', async () => {
    const { cart } = await newCart()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('banco fora'))
    vi.spyOn(payload.db, 'find').mockImplementation(down)
    vi.spyOn(payload.db, 'findOne').mockImplementation(down)
    const res = await post({ cartID: cart.id, click: crypto.randomUUID() })
    vi.restoreAllMocks()
    expect(res.status).toBe(503)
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
