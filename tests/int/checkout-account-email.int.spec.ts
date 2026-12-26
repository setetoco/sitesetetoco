// @vitest-environment node
import { Order } from 'mercadopago'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import type { Cart } from '@/payload-types'
import config from '@/payload.config'

import { BUYER_CPF, checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { FAKE_TURNSTILE_TOKEN } from '../helpers/fakeTurnstile'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Compra só com conta (D-0036): o pedido usa o e-mail da conta (decisão do dono, 07/12/2026: a
 * Entrega trocar o e-mail digitado pelo da conta não é defeito) e ignora o `customerEmail` do
 * corpo. Prova pela rota de verdade (config da loja): um e-mail digitado inválido não pesa para
 * a logada (o pedido chega ao Turnstile); sem login, com o carrinho de outra pessoa ou sem o
 * papel de cliente, a recusa vem antes do anti-robô. O Mercado Pago nunca é chamado.
 */
const URL = 'http://localhost:3000/api/payments/mercadopago/initiate'
const PASSWORD = 'senha-de-teste-123'
const TYPED = 'nao-e-um-email'
const LOGIN = 'Entre ou cadastre-se para finalizar a compra.'
const NOT_YOURS = 'Este carrinho não é o da sua conta. Atualize a página para continuar.'

describe('POST /api/payments/mercadopago/initiate: a logada paga com o e-mail da conta', () => {
  let payload: Payload
  const startedAt = new Date()
  const stamp = startedAt.getTime()
  let accountCart: Cart
  let guestCart: Cart
  let guestSecret: string
  let token: string
  let adminCart: Cart
  let adminToken: string
  let otherToken: string
  const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN

  beforeAll(async () => {
    payload = await getPayload({ config })
    // O admin nasce antes da cliente.
    const adminEmail = `email-conta-admin-${stamp}@exemplo.com.br`
    const admin = await payload.create({
      collection: 'users',
      data: { email: adminEmail, password: PASSWORD, roles: ['admin'] },
    })
    adminToken = (
      await payload.login({ collection: 'users', data: { email: adminEmail, password: PASSWORD } })
    ).token!
    const email = `email-conta-${stamp}@exemplo.com.br`
    const user = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
    })
    token = (await payload.login({ collection: 'users', data: { email, password: PASSWORD } }))
      .token!
    const otherEmail = `email-outra-conta-${stamp}@exemplo.com.br`
    await payload.create({
      collection: 'users',
      data: { email: otherEmail, password: PASSWORD, roles: ['customer'] },
    })
    otherToken = (
      await payload.login({ collection: 'users', data: { email: otherEmail, password: PASSWORD } })
    ).token!
    const photo = await fakeMedia(payload, 'Foto do e-mail da conta')
    const product = await payload.create({
      collection: 'products',
      data: {
        title: `Vela e-mail da conta ${stamp}`,
        slug: `vela-email-da-conta-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const items = [{ product: product.id, quantity: 1 }]
    accountCart = await payload.create({
      collection: 'carts',
      data: { items, currency: 'BRL', customer: user.id },
    })
    guestCart = await payload.create({ collection: 'carts', data: { items, currency: 'BRL' } })
    adminCart = await payload.create({
      collection: 'carts',
      data: { items, currency: 'BRL', customer: admin.id },
    })
    // O segredo do convidado só sai na criação (afterRead do plugin) ou direto do banco.
    guestSecret =
      guestCart.secret ??
      (await payload.db.findOne<Cart>({
        collection: 'carts',
        where: { id: { equals: guestCart.id } },
      }))!.secret!
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
    await deleteDocsCreatedSince(startedAt)
  })

  /** O pedido de pagamento da tela, com o e-mail digitado `TYPED` no corpo. */
  const body = (cart: Cart, extra: Record<string, unknown> = {}) => {
    const { contact, delivery, shipping } = checkoutData()
    return {
      cartID: cart.id,
      ...extra,
      currency: 'BRL',
      customerEmail: TYPED,
      payment: { method: 'pix' },
      payer: { cpf: BUYER_CPF },
      contact,
      delivery,
      shipping: { service: shipping.service, seenCents: shipping.cents },
      seenProductsCents: 5000,
      turnstileToken: FAKE_TURNSTILE_TOKEN,
      click: crypto.randomUUID(),
    }
  }
  const send = (payloadBody: unknown, headers: Record<string, string> = {}) =>
    handleEndpoints({
      config,
      request: new Request(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payloadBody),
      }),
    })
  /** A Cloudflare falsa recusa o Turnstile; o Mercado Pago, vigiado, nunca é chamado. */
  function watch() {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ success: false }))
    const created = vi.spyOn(Order.prototype, 'create')
    return { fetched, created }
  }

  test('logada: o e-mail digitado não pesa (vale o da conta), e o pedido segue até o anti-robô', async () => {
    const { fetched, created } = watch()
    const response = await send(body(accountCart), { Authorization: `JWT ${token}` })
    expect(await response.json()).toMatchObject({ error: true, status: 403, code: 'turnstile' })
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(created).not.toHaveBeenCalled()
  })

  // Compra só com conta (D-0036, R1): sem login, o pagamento nem começa; o anti-robô e o
  // Mercado Pago não são chamados. Quem recusa é a guarda do `initiate` (`initiateGuard.ts`), com
  // HTTP 401 e o mesmo envelope das recusas do pagamento (`status`, `code`).
  test('convidada (sem login), mesmo com o segredo do carrinho: 401 "entre na sua conta", antes do anti-robô', async () => {
    const { fetched, created } = watch()
    const response = await send(body(guestCart, { secret: guestSecret }))
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({
      error: true,
      status: 401,
      code: 'login',
      message: LOGIN,
    })
    expect(fetched).not.toHaveBeenCalled()
    expect(created).not.toHaveBeenCalled()
  })

  test('logada pagando o carrinho de convidado (pelo segredo): 403, antes do anti-robô', async () => {
    const { fetched, created } = watch()
    const response = await send(body(guestCart, { secret: guestSecret }), {
      Authorization: `JWT ${token}`,
    })
    expect(await response.json()).toMatchObject({
      error: true,
      status: 403,
      code: 'conta',
      message: NOT_YOURS,
    })
    expect(fetched).not.toHaveBeenCalled()
    expect(created).not.toHaveBeenCalled()
  })

  // Outra conta que entra em outra aba, com o Pagamento da 1ª ainda na tela (P-2073).
  test('logada pagando o carrinho da conta de outra cliente: o plugin nem o acha (404), antes do anti-robô', async () => {
    const { fetched, created } = watch()
    const response = await send(body(accountCart), { Authorization: `JWT ${otherToken}` })
    expect(response.status).toBe(404)
    expect(fetched).not.toHaveBeenCalled()
    expect(created).not.toHaveBeenCalled()
  })

  test('admin sem o papel de cliente, com o próprio carrinho: 403, antes do anti-robô', async () => {
    const { fetched, created } = watch()
    const response = await send(body(adminCart), { Authorization: `JWT ${adminToken}` })
    expect(await response.json()).toMatchObject({
      error: true,
      status: 403,
      code: 'conta',
      message: NOT_YOURS,
    })
    expect(fetched).not.toHaveBeenCalled()
    expect(created).not.toHaveBeenCalled()
  })
})
