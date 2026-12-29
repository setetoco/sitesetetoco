// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as joinRoute } from '@/app/(app)/conta/carrinho/route'
import type { Cart } from '@/payload-types'
import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'

import { BUYER_CPF } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { webhookRequest } from '../helpers/mercadopagoWebhook'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * Falha do banco nas rotas que leem o segredo do carrinho ou liquidam um pagamento (P-1120): a
 * mensagem do erro do Postgres repete os parâmetros da consulta, e o `routeError` do Payload a
 * loga inteira. A loja troca o erro por um limpo (`cleanError`) ou o loga só com o nome e o
 * código (`safeErrorFields`). Pela rota REST de verdade (`handleEndpoints`), com o log vigiado.
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const PASSWORD = 'Senha-de-teste-123'
const EMAIL = 'cliente-do-log@exemplo.com.br'
let productID: number
let token: string

/** Erro do banco como o Drizzle o embrulha: a consulta com os parâmetros na mensagem. */
const leakyError = (...params: string[]) =>
  Object.assign(new Error(`Failed query: select … params: ${params.join(',')}`), {
    cause: Object.assign(new Error(`detalhe: ${params.join(',')}`), { code: '57P01' }),
  })

/** Tudo o que foi ao log (o `payload.logger` e o `console`), com mensagem e pilha dos erros. */
function watchLogs() {
  const spies = [
    ...(['error', 'warn', 'info', 'fatal'] as const).map((level) =>
      vi.spyOn(payload.logger, level),
    ),
    vi.spyOn(console, 'error').mockImplementation(() => {}),
  ]
  const text = (value: unknown): string =>
    JSON.stringify(value, (_, v: unknown) =>
      v instanceof Error ? { ...v, message: v.message, stack: v.stack, cause: v.cause } : v,
    ) ?? ''
  return () => spies.flatMap((spy) => spy.mock.calls.map(text)).join('\n')
}

const secretOf = async (cart: Cart) =>
  (await payload.db.findOne<Cart>({ collection: 'carts', where: { id: { equals: cart.id } } }))!
    .secret!

beforeAll(async () => {
  payload = await getPayload({ config })
  await payload.create({
    collection: 'users',
    data: { email: EMAIL, password: PASSWORD, roles: ['customer'] },
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })
  token = await sessionToken(payload, { email: EMAIL, password: PASSWORD })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela do log ${stamp}`,
        slug: `vela-do-log-${stamp}`,
        gallery: [{ image: await fakeMedia(payload, 'Foto do log') }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

const guestCart = () =>
  payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
  })

/** O banco falha na leitura do carrinho, com o segredo na mensagem. */
const failCartRead = (secret: string) => {
  const findOne = payload.db.findOne.bind(payload.db)
  vi.spyOn(payload.db, 'findOne').mockImplementation(((args: Parameters<typeof findOne>[0]) =>
    args.collection === 'carts'
      ? Promise.reject(leakyError(secret))
      : findOne(args)) as typeof findOne)
}

describe('falha do banco nas rotas do carrinho: o segredo não vai ao log (P-1120)', () => {
  test('POST /api/carts/<id>/add-item do convidado → 500 e nada do segredo no log', async () => {
    const cart = await guestCart()
    const secret = await secretOf(cart)
    failCartRead(secret)
    const logs = watchLogs()
    const response = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/carts/${cart.id}/add-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret, item: { product: productID }, quantity: 1 }),
      }),
    })
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain(secret)
    const logged = logs()
    expect(logged).toContain('Carrinho: falha ao editar os itens')
    expect(logged).toContain('57P01')
    expect(logged).not.toContain(secret)
  })

  test('POST /conta/carrinho no login → 503 e nada do segredo do convidado no log', async () => {
    const source = await guestCart()
    const secret = await secretOf(source)
    failCartRead(secret)
    const logs = watchLogs()
    const response = await joinRoute(
      new Request('http://localhost:3000/conta/carrinho', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${token}` },
        body: JSON.stringify({ cartID: source.id, secret }),
      }),
    )
    expect(response.status).toBe(503)
    expect(JSON.stringify(await response.json())).not.toContain(secret)
    const logged = logs()
    expect(logged).toContain('Carrinho: falha ao juntar ao da conta')
    expect(logged).toContain('57P01')
    expect(logged).not.toContain(secret)
  })
})

describe('falha do banco ao liquidar pelo webhook: nada do cliente no log (P-1120)', () => {
  const SECRET = 'segredo-de-teste-do-webhook-do-log'
  const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
  afterEach(() => {
    process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  })

  test('→ 500 "Tente de novo." (o MP reenvia), e o log só com o id e o código', async () => {
    process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
    const paymentId = `${stamp}9`
    const reference = crypto.randomUUID()
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: EMAIL,
        amount: 5000,
        currency: 'BRL',
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: { paymentId, reference },
      },
    })
    const payment = {
      id: paymentId,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: reference,
    } as PaymentResponse
    const gateway = (): MercadoPagoGateway =>
      ({ getPayment: async () => payment }) as unknown as MercadoPagoGateway
    const handler = mercadoPagoAdapter({ gateway }).endpoints!.find(
      (e) => e.path === '/webhooks',
    )!.handler
    // A liquidação lê a tentativa e o banco cai com os dados do cliente na mensagem.
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<typeof find>[0]) =>
      args.collection === 'transactions'
        ? Promise.reject(leakyError(EMAIL, BUYER_CPF, reference))
        : find(args)) as typeof find)
    const logs = watchLogs()
    const response = await handler(await webhookRequest(payload, paymentId, { secret: SECRET }))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ message: 'Tente de novo.' })
    const logged = logs()
    expect(logged).toContain('Webhook do Mercado Pago: falha ao liquidar o pagamento')
    expect(logged).toContain('57P01')
    for (const leak of [EMAIL, BUYER_CPF, reference]) expect(logged).not.toContain(leak)
    expect((await payload.findByID({ collection: 'transactions', id: tx.id })).status).toBe(
      'pending',
    )
  })
})
