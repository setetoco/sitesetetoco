import { CardToken, MercadoPagoConfig } from 'mercadopago'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'

import { checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { webhookRequest } from '../helpers/mercadopagoWebhook'
import { shippingData } from '../helpers/shippingData'

/**
 * Ponta a ponta no SANDBOX do Mercado Pago (credenciais de teste do .env.test):
 * pagamento real criado pelo adaptador, notificação assinada entregue ao webhook
 * local, que busca o pagamento REAL no MP e muda a transação/pedido.
 * Cartões de teste (/mp-test-cards, Brasil): o nome do titular define o resultado.
 */
// Mastercard de teste do Brasil (documentação oficial, "Cartões de teste", bloco MLB). O número
// 5031 4332 1540 6351 das referências do plugin responde "bin_not_found" (400) no Brasil.
const CARD = { number: '5480832801033311', month: '11', year: '2030', cvv: '123', brand: 'master' }
const CPF = '12345678909'
/** Preço do produto do teste: 1 unidade por carrinho, é também o total dos produtos visto. */
const PRICE_CENTS = 5000
// Segredo só deste teste: a notificação é assinada aqui e validada pelo endpoint.
const SECRET = 'segredo-do-teste-de-rede'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET

let payload: Payload
let productID: number
const startedAt = new Date()
const adapter = mercadoPagoAdapter()
const webhook = adapter.endpoints!.find((e) => e.path === '/webhooks')!.handler

async function cardToken(holder: 'APRO' | 'OTHE'): Promise<string> {
  const tokens = new CardToken(
    new MercadoPagoConfig({ accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN! }),
  )
  const token = await tokens.create({
    body: {
      card_number: CARD.number,
      expiration_month: CARD.month,
      expiration_year: CARD.year,
      security_code: CARD.cvv,
      // O tipo do SDK não traz `cardholder`, mas a API aceita: é ele que define o resultado no sandbox.
      cardholder: { name: holder, identification: { type: 'CPF', number: CPF } },
    } as never,
  })
  return token.id!
}

async function pay(payment: Record<string, unknown>) {
  const cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
  })
  const req = await createLocalReq({}, payload)
  const { contact, delivery, shipping } = checkoutData()
  // Contato, entrega, frete e total dos produtos vistos e token de teste do Turnstile; no
  // cartão, o CPF do titular.
  req.data = {
    payment: payment.method === 'card' ? { ...payment, holderCpf: CPF } : payment,
    payer: { cpf: CPF },
    contact,
    delivery,
    shipping: { service: shipping.service, seenCents: shipping.cents },
    seenProductsCents: PRICE_CENTS,
    turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
  }
  const result = await adapter.initiatePayment({
    data: {
      cart: cart as never,
      currency: 'BRL',
      // Pagador diferente da conta vendedora (regra do sandbox). Domínio `@testuser.com`
      // é recusado pela API de Payments com credencial de teste (403, código 4390).
      customerEmail: `comprador-${Date.now()}@gmail.com`,
      billingAddress: {} as never,
    },
    req,
    transactionsSlug: 'transactions',
  })
  return { result: result as Record<string, unknown>, cart }
}

async function deliver(paymentId: string) {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  return webhook(await webhookRequest(payload, paymentId, { secret: SECRET }))
}

const transaction = (id: unknown) =>
  payload.findByID({ collection: 'transactions', id: id as number, depth: 0 })

beforeAll(async () => {
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()) {
    throw new Error(
      'Faltam as credenciais DE TESTE do Mercado Pago no .env.test (MERCADOPAGO_ACCESS_TOKEN).',
    )
  }
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload)
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: photo }],
        title: 'Vela de teste (sandbox)',
        slug: `vela-sandbox-${startedAt.getTime()}`,
        ...shippingData(),
        _status: 'published',
        inventory: 5,
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
      },
    })
  ).id
})

afterAll(async () => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  await deleteDocsCreatedSince(startedAt)
})

describe('Mercado Pago no sandbox', () => {
  test('cartão APRO: aprovado no MP → webhook → pedido pago, estoque baixado', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('APRO'),
      paymentMethodID: CARD.brand,
      installments: 1,
    })
    expect(result).toMatchObject({ status: 'approved' })
    expect((await transaction(result.transactionID)).status).toBe('pending') // só o webhook muda

    const res = await deliver(String(result.paymentID))
    expect(res.status).toBe(200)
    const tx = await transaction(result.transactionID)
    expect(tx.status).toBe('succeeded')
    const order = await payload.findByID({ collection: 'orders', id: tx.order as number, depth: 0 })
    expect(order).toMatchObject({ status: 'processing', amount: 5000 })
    expect(
      (await payload.findByID({ collection: 'products', id: productID, depth: 0 })).inventory,
    ).toBe(4)
  })

  test('cartão OTHE: recusado no MP → webhook → transação failed, sem pedido', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('OTHE'),
      paymentMethodID: CARD.brand,
      installments: 1,
    })
    expect(result).toMatchObject({ status: 'rejected' })
    await deliver(String(result.paymentID))
    const tx = await transaction(result.transactionID)
    expect(tx.status).toBe('failed')
    expect(tx.order ?? null).toBeNull()
  })

  test('cartão em 3x: o MP recebe o total e as 3 parcelas', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('APRO'),
      paymentMethodID: CARD.brand,
      installments: 3,
    })
    expect(result).toMatchObject({ status: 'approved' })
    const { getPayment } = (await import('@/payments/mercadopago/client')).mercadoPagoGateway()
    const real = await getPayment(String(result.paymentID))
    expect(real).toMatchObject({
      transaction_amount: 50,
      installments: 3,
      external_reference: (await transaction(result.transactionID)).mercadopago?.reference,
    })
  })

  test('Pix: pagamento pendente com QR, desconto e validade de 1 h', async () => {
    const before = Date.now()
    const { result } = await pay({ method: 'pix' })
    expect(result).toMatchObject({ status: 'pending' })
    const pix = result.pix as { qrCode: string; qrCodeBase64: string; expiresAt: string }
    expect(pix.qrCode.length).toBeGreaterThan(20)
    expect(pix.qrCodeBase64.length).toBeGreaterThan(20)
    const minutes = (Date.parse(pix.expiresAt) - before) / 60_000
    expect(minutes).toBeGreaterThan(58)
    expect(minutes).toBeLessThan(62)
    expect((await transaction(result.transactionID)).amount).toBe(4750) // R$ 50,00 de produtos com 5%, frete 0
    // pendente no MP: o webhook não muda nada
    await deliver(String(result.paymentID))
    expect((await transaction(result.transactionID)).status).toBe('pending')
  })

  // Premissa da reconciliação (initiatePayment.ts): 2 min depois de criado, um pagamento
  // sem resposta já aparece na busca por `external_reference`.
  test('busca por referência acha o pagamento criado em menos de 2 min', async () => {
    const { result } = await pay({ method: 'pix' })
    const reference = (await transaction(result.transactionID)).mercadopago?.reference
    expect(reference).toBeTruthy()
    const { searchPayments } = (await import('@/payments/mercadopago/client')).mercadoPagoGateway()
    const started = Date.now()
    let found: { id?: unknown; external_reference?: string }[] = []
    while (Date.now() - started < 120_000) {
      found = await searchPayments(reference!)
      if (found.length > 0) break
      await new Promise((resolve) => setTimeout(resolve, 5_000))
    }
    const elapsed = Date.now() - started
    process.stderr.write(
      `[sandbox] busca por referência: ${found.length} resultado(s) em ${elapsed} ms\n`,
    )
    expect(found.map((p) => String(p.id))).toEqual([String(result.paymentID)])
    expect(found[0]!.external_reference).toBe(reference)
    expect(elapsed).toBeLessThan(120_000)
  }, 150_000)
})
