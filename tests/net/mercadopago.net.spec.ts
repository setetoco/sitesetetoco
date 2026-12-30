import { CardToken, MercadoPagoConfig, Order } from 'mercadopago'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { installmentPlan } from '@/lib/payment'
import { quoteCart } from '@/lib/shipping/quote'
import { turnstileEnv } from '@/lib/turnstile'
import { shippingSettingsData } from '@/endpoints/seed'
import type { Cart, Shipping, User } from '@/payload-types'
import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

import { checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { FAKE_SHIPPING_BASE, fakeShippingFetch } from '../helpers/fakeShippingRoutes'
import { assertMercadoPagoTestAccount } from '../helpers/mercadopagoTestAccount'
import { FAKE_TURNSTILE_TOKEN } from '../helpers/fakeTurnstile'
import { fakeMedia } from '../helpers/media'
import { webhookRequest } from '../helpers/mercadopagoWebhook'
import { shippingData } from '../helpers/shippingData'
import { approvedWithin, cancelStuckPix } from '../helpers/stuckPix'

/**
 * Ponta a ponta no SANDBOX do Mercado Pago (credenciais de teste do .env.test):
 * pagamento real criado pelo adaptador, notificação assinada entregue ao webhook
 * local, que busca o pagamento REAL no MP e muda a transação/pedido. O frete é falso
 * e fixo, sem rede (`fakeShippingFetch`, as mesmas respostas do servidor falso do e2e:
 * SEDEX de R$ 39,90 para o CEP do teste), para este teste não depender do sandbox do
 * Melhor Envio (decisão do dono, 05/12/2026; o sandbox dele tem o próprio teste,
 * `melhor-envio.net.spec.ts`). O adaptador recota com ele, e o teste manda como "visto"
 * o valor da mesma cotação (`quoteCart`), como a tela faria.
 * Cartões de teste (/mp-test-cards, Brasil): o nome do titular define o resultado.
 */
// Mastercard de teste do Brasil (documentação oficial, "Cartões de teste", bloco MLB). O número
// 5031 4332 1540 6351 das referências do plugin responde "bin_not_found" (400) no Brasil.
const CARD = { number: '5480832801033311', month: '11', year: '2030', cvv: '123', brand: 'master' }
const CPF = '12345678909'
/** Preço do produto do teste: 1 unidade por carrinho, é também o total dos produtos visto. */
const PRICE_CENTS = 5000
/** R$ 50,00 de produtos com 5% de Pix: o desconto vale só nos produtos (`orderTotals`). */
const PIX_PRODUCTS_CENTS = 4750
// Segredo só deste teste: a notificação é assinada aqui e validada pelo endpoint.
const SECRET = 'segredo-do-teste-de-rede'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET

let payload: Payload
let savedShipping: Shipping | undefined
let productID: number
/**
 * A cliente logada que paga (compra só com conta, D-0036): o e-mail dela é o `payer.email`.
 * Pagador diferente da conta vendedora; a Orders aceita qualquer e-mail válido (medido em
 * 05/12/2026 com a conta vendedor de teste).
 */
let buyer: User
/** Frete do Melhor Envio falso (`fakeShippingRoutes`) para o endereço do `checkoutData` (SEDEX, 1 unidade). */
let shippingCents: number
const startedAt = new Date()
/** Frete pelo Melhor Envio e ViaCEP falsos: a mesma cotação no adaptador e no teste. */
const shippingDeps = (now: Date) => ({
  fetch: fakeShippingFetch,
  melhorEnvio: {
    token: 'token-do-frete-falso',
    baseUrl: FAKE_SHIPPING_BASE,
    contactEmail: 'teste@exemplo.com',
  },
  viaCepBaseUrl: `${FAKE_SHIPPING_BASE}/viacep`,
  now,
})
const adapter = mercadoPagoAdapter({
  checkoutDeps: () => ({
    fetch,
    now: () => new Date(),
    turnstileSecret: turnstileEnv().secretKey,
    quote: shippingDeps(new Date()),
  }),
})
const webhook = adapter.endpoints!.find((e) => e.path === '/webhooks')!.handler
const { delivery: DELIVERY, shipping: SHIPPING } = checkoutData()

/** Total no cartão (produtos + frete) e no Pix (produtos com desconto + frete cheio). */
const cardCents = () => PRICE_CENTS + shippingCents
const pixCents = () => PIX_PRODUCTS_CENTS + shippingCents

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

/**
 * Inicia o pagamento como a tela: carrinho novo (ou o dado, para uma 2ª tentativa),
 * contato, entrega, frete e total dos produtos vistos e token de teste do Turnstile;
 * no cartão, o CPF do titular. `number` troca o número do endereço; `name`, o nome do
 * comprador (no sandbox, o primeiro nome decide o resultado do Pix).
 */
async function pay(
  payment: Record<string, unknown>,
  opts: { cart?: Cart; number?: string; name?: string } = {},
) {
  const cart =
    opts.cart ??
    (await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    }))
  const req = await createLocalReq({ user: buyer }, payload)
  const { contact, delivery } = checkoutData()
  req.data = {
    payment: payment.method === 'card' ? { ...payment, holderCpf: CPF } : payment,
    payer: { cpf: CPF },
    contact: { ...contact, ...(opts.name ? { name: opts.name } : {}) },
    delivery: { ...delivery, ...(opts.number ? { number: opts.number } : {}) },
    shipping: { service: SHIPPING.service, seenCents: shippingCents },
    seenProductsCents: PRICE_CENTS,
    turnstileToken: FAKE_TURNSTILE_TOKEN,
    click: crypto.randomUUID(),
  }
  const result = await adapter.initiatePayment({
    data: {
      cart: cart as never,
      currency: 'BRL',
      customerEmail: buyer.email,
      billingAddress: {} as never,
    },
    req,
    transactionsSlug: 'transactions',
  })
  // A resposta só leva a referência (o id da tentativa e o do MP ficam no servidor): os 2 vêm da
  // tentativa achada por ela, para os testes abaixo lerem o banco e o MP.
  const reference = (result as { reference?: unknown }).reference
  const found =
    typeof reference === 'string'
      ? (
          await payload.find({
            collection: 'transactions',
            depth: 0,
            limit: 1,
            overrideAccess: true,
            where: { 'mercadopago.reference': { equals: reference } },
          })
        ).docs[0]
      : undefined
  return {
    result: {
      ...(result as Record<string, unknown>),
      transactionID: found?.id,
      paymentID: found?.mercadopago?.paymentId ?? undefined,
    } as Record<string, unknown>,
    cart,
  }
}

async function deliver(paymentId: string) {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  return webhook(await webhookRequest(payload, paymentId, { secret: SECRET }))
}

const transaction = (id: unknown) =>
  payload.findByID({ collection: 'transactions', id: id as number, depth: 0 })

/** O pagamento como está no MP agora, no formato que a loja lê. */
const realPayment = (id: unknown) => mercadoPagoGateway().getPayment(String(id))

/** A order como o MP a guarda (itens, entrega, total pago): o que a tradução não traz. */
const realOrder = (id: unknown) =>
  new Order(
    new MercadoPagoConfig({ accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN!.trim() }),
  ).get({ id: String(id) })

beforeAll(async () => {
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()) {
    throw new Error(
      'Faltam as credenciais DE TESTE do Mercado Pago no .env.test (MERCADOPAGO_ACCESS_TOKEN).',
    )
  }
  await assertMercadoPagoTestAccount(process.env.MERCADOPAGO_ACCESS_TOKEN.trim())
  payload = await getPayload({ config })
  buyer = await payload.create({
    collection: 'users',
    data: {
      email: `comprador-${Date.now()}@gmail.com`,
      password: 'senha-de-teste',
      roles: ['customer'],
    },
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })
  // O frete falso só cota a partir da origem do seed: o global "Frete" do banco de teste é
  // gravado com ela aqui (o seed do e2e pode não ter rodado) e volta ao que era no fim, se já
  // existia (o Payload não apaga um global: sem ele antes, ficam os valores do seed).
  savedShipping = await payload.findGlobal({ slug: 'shipping', depth: 0, overrideAccess: true })
  await payload.updateGlobal({ slug: 'shipping', data: shippingSettingsData })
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
  // A cotação que a tela mostraria (`POST /carrinho/frete` usa a mesma função; aqui, o frete falso).
  const quote = await quoteCart(
    payload,
    { cep: DELIVERY.postalCode, itens: [{ produto: productID, quantidade: 1 }] },
    shippingDeps(new Date()),
    { strict: true },
  )
  if (!quote.ok) throw new Error(`Cotação do frete falso falhou: ${quote.erro}`)
  const option = quote.body.opcoes.find(({ servico }) => servico === SHIPPING.service)
  if (!option) throw new Error(`O frete falso não cotou ${SHIPPING.service} para o CEP do teste.`)
  shippingCents = option.precoCentavos
  // Frete zero não provaria que ele entra no total.
  if (!(shippingCents > 0)) throw new Error('O frete falso cotou zero: os totais não provam nada.')
  process.stderr.write(`[frete falso] ${SHIPPING.service}: ${shippingCents} centavos\n`)
})

afterAll(async () => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  if (savedShipping?.createdAt) {
    const { originCep, handlingDays, services } = savedShipping
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('Mercado Pago no sandbox', () => {
  test('cartão APRO em 1x: aprovado no MP com o total com frete → webhook → pedido pago com esse total, estoque baixado', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('APRO'),
      paymentMethodID: CARD.brand,
      installments: 1,
    })
    expect(result).toMatchObject({ status: 'approved' })
    const pending = await transaction(result.transactionID)
    expect(pending).toMatchObject({ status: 'pending', amount: cardCents() }) // só o webhook muda
    expect(await realPayment(result.paymentID)).toMatchObject({
      transaction_amount: cardCents() / 100,
      installments: 1,
    })
    // No MP: os itens (produto + frete) vão, porque no cartão somam o total cobrado; em 1x,
    // o comprador paga exatamente o total (sem juros).
    const mpOrder = await realOrder(result.paymentID)
    expect(Math.round(Number(mpOrder.total_paid_amount) * 100)).toBe(cardCents())
    const items = mpOrder.items ?? []
    const freight = items.find((i) => i.external_code === `frete-${SHIPPING.service}`)
    expect(freight).toMatchObject({ title: expect.any(String) })
    expect(Number(freight!.unit_price)).toBe(shippingCents / 100)
    const itemsSum = items.reduce((sum, i) => sum + Number(i.unit_price) * Number(i.quantity), 0)
    expect(Math.round(itemsSum * 100)).toBe(cardCents())

    const res = await deliver(String(result.paymentID))
    expect(res.status).toBe(200)
    const tx = await transaction(result.transactionID)
    expect(tx.status).toBe('succeeded')
    // Passo 1.4/1.5: total pago, parcelas e hora da aprovação (last_updated_date) na tentativa.
    expect(tx.mercadopago).toMatchObject({ paidAmount: cardCents(), installments: 1 })
    expect(Date.parse(tx.mercadopago!.approvedAt!)).toBeGreaterThan(Date.now() - 10 * 60_000)
    const order = await payload.findByID({ collection: 'orders', id: tx.order as number, depth: 0 })
    expect(order).toMatchObject({
      status: 'processing',
      amount: cardCents(),
      shipping: { service: SHIPPING.service, cents: shippingCents },
    })
    expect(
      (await payload.findByID({ collection: 'products', id: productID, depth: 0 })).inventory,
    ).toBe(4)
  })

  test('cartão OTHE: recusado no MP (a tentativa fecha como failed) → webhook responde 200 e não cria pedido', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('OTHE'),
      paymentMethodID: CARD.brand,
      installments: 1,
    })
    expect(result).toMatchObject({ status: 'rejected' })
    expect((await deliver(String(result.paymentID))).status).toBe(200)
    const tx = await transaction(result.transactionID)
    expect(tx).toMatchObject({ status: 'failed', amount: cardCents() })
    expect(tx.order ?? null).toBeNull()
  })

  test('cartão em 3x: o MP recebe o total com frete e as 3 parcelas', async () => {
    const { result } = await pay({
      method: 'card',
      token: await cardToken('APRO'),
      paymentMethodID: CARD.brand,
      installments: 3,
    })
    expect(result).toMatchObject({ status: 'approved' })
    const real = await realPayment(result.paymentID)
    expect(real).toMatchObject({
      transaction_amount: cardCents() / 100,
      installments: 3,
      external_reference: (await transaction(result.transactionID)).mercadopago?.reference,
    })
    // A order leva o máximo e o "sem juros" (P-1125): em 3x o comprador paga o total, sem juros.
    const order = await realOrder(result.paymentID)
    process.stderr.write(
      `[sandbox] 3x: total ${order.total_amount}, total pago ${order.total_paid_amount}, config ${JSON.stringify(order.config?.payment_method)}\n`,
    )
    expect(Math.round(Number(order.total_paid_amount) * 100)).toBe(cardCents())
  })

  test('Pix: pendente com QR e validade de 1 h; valor = produtos com desconto + frete cheio; sem itens (não somam o total com desconto)', async () => {
    const before = Date.now()
    const { result } = await pay({ method: 'pix' })
    expect(result).toMatchObject({ status: 'pending' })
    const pix = result.pix as { qrCode: string; qrCodeBase64: string; expiresAt: string }
    expect(pix.qrCode.length).toBeGreaterThan(20)
    expect(pix.qrCodeBase64.length).toBeGreaterThan(20)
    const minutes = (Date.parse(pix.expiresAt) - before) / 60_000
    expect(minutes).toBeGreaterThan(58)
    expect(minutes).toBeLessThan(62)
    expect((await transaction(result.transactionID)).amount).toBe(pixCents())

    // No MP: cobra o valor do Pix. Os itens (produto cheio + frete) somariam mais que ele, e
    // a Orders recusa a order cujos itens não somam o total: no Pix com desconto eles não vão.
    const real = await realPayment(result.paymentID)
    expect(real.transaction_amount).toBe(pixCents() / 100)
    const order = await realOrder(result.paymentID)
    expect(order.items ?? []).toEqual([])
    expect(order.total_amount).toBe((pixCents() / 100).toFixed(2))

    // pendente no MP: o webhook não muda nada
    await deliver(String(result.paymentID))
    expect((await transaction(result.transactionID)).status).toBe('pending')
  })

  test('Pix novo no mesmo carrinho cancela o anterior no MP', async () => {
    const first = await pay({ method: 'pix' })
    expect(first.result).toMatchObject({ status: 'pending' })

    const second = await pay({ method: 'pix' }, { cart: first.cart })
    expect(second.result).toMatchObject({ status: 'pending' })
    expect(second.result.paymentID).not.toBe(first.result.paymentID)

    expect((await realPayment(first.result.paymentID)).status).toBe('cancelled')
    expect((await transaction(first.result.transactionID)).status).toBe('cancelled')
    expect((await realPayment(second.result.paymentID)).status).toBe('pending')
    expect((await transaction(second.result.transactionID)).status).toBe('pending')
  })

  test('Pix aprovado no sandbox (comprador APRO) → webhook → pedido pago com o valor do Pix, estoque baixado', async () => {
    // O sandbox da Orders aprova sozinho o Pix do comprador "APRO" (cerca de 8 s, medido em
    // 05/12/2026): o Pix pago de ponta a ponta, que a API de Payments não deixava testar. Às vezes
    // ele passa de 60 s `pending`: cancelado, anotado e pago de novo, uma vez só (P-2036).
    let result: Awaited<ReturnType<typeof pay>>['result']
    let inventory: number
    for (let round = 1; ; round++) {
      inventory = (await payload.findByID({ collection: 'products', id: productID, depth: 0 }))
        .inventory!
      ;({ result } = await pay({ method: 'pix' }, { name: 'APRO Teste' }))
      expect(result).toMatchObject({ status: 'pending' })
      if (await approvedWithin(String(result.paymentID))) break
      const note = await cancelStuckPix('test:net', String(result.paymentID))
      expect(round, `2 Pix seguidos sem aprovação: ${note}`).toBe(1)
    }

    const res = await deliver(String(result.paymentID))
    expect(res.status).toBe(200)
    const tx = await transaction(result.transactionID)
    expect(tx.status).toBe('succeeded')
    const order = await payload.findByID({ collection: 'orders', id: tx.order as number, depth: 0 })
    expect(order).toMatchObject({
      status: 'processing',
      amount: pixCents(),
      shipping: { service: SHIPPING.service, cents: shippingCents },
    })
    expect(
      (await payload.findByID({ collection: 'products', id: productID, depth: 0 })).inventory,
    ).toBe(inventory - 1)
    // Até 2 Pix de 60 s cada (P-2036), mais o cancelamento e o aviso.
  }, 200_000)

  test('endereço com número "S/N" é aceito pelo MP', async () => {
    // A Orders valida o corpo na criação (um campo recusado dá 400 e nenhum Pix nasce) e
    // só devolve o endereço na resposta da criação, nunca na leitura (medido em 05/12/2026):
    // a prova é a order criada e o número guardado na transação.
    const { result } = await pay({ method: 'pix' }, { number: 'S/N' })
    expect(result).toMatchObject({ status: 'pending' })
    expect((await realPayment(result.paymentID)).status).toBe('pending')
    expect((await transaction(result.transactionID)).delivery?.number).toBe('S/N')
  })

  // A forma da busca vazia (client.ts conta só ela como "nada lá"; medida em 07/12/2026): uma
  // referência que nunca existiu devolve lista vazia, não erro.
  test('busca por uma referência que nunca existiu → lista vazia (a forma real da busca vazia)', async () => {
    const { searchPayments } = mercadoPagoGateway()
    expect(await searchPayments(crypto.randomUUID(), new Date())).toEqual([])
  })

  // Premissa da reconciliação (initiatePayment.ts): 2 min depois de criado, um pagamento
  // sem resposta já aparece na busca por `external_reference`.
  test('busca por referência acha o pagamento criado em menos de 2 min', async () => {
    const { result } = await pay({ method: 'pix' })
    const reference = (await transaction(result.transactionID)).mercadopago?.reference
    expect(reference).toBeTruthy()
    const { searchPayments } = mercadoPagoGateway()
    const started = Date.now()
    let found: { id?: unknown; external_reference?: string }[] = []
    while (Date.now() - started < 120_000) {
      found = await searchPayments(reference!, new Date(started))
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

  // A vitrine mostra a parcela do Mercado Pago (decisão do dono, 15/12/2026): o
  // `installment_amount` que o formulário do cartão também mostra, no número de parcelas da
  // loja. Os valores medidos no sandbox (com os meios centavos de 2x, R$ 10,03 o que vai
  // para baixo) e um que não divide em 3 (R$ 45,34, P-2414).
  test('a parcela da vitrine é a que o Mercado Pago mostra', async () => {
    for (const cents of [3290, 5780, 10000, 1001, 1003, 1499, 4534]) {
      const plan = installmentPlan(cents)!
      const url = new URL('https://api.mercadopago.com/v1/payment_methods/installments')
      url.searchParams.set('amount', (cents / 100).toFixed(2))
      url.searchParams.set('payment_method_id', CARD.brand)
      url.searchParams.set('bin', CARD.number.slice(0, 6))
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN!.trim()}` },
        signal: AbortSignal.timeout(10_000),
      })
      // o valor junto: a falha diz qual deles o MP recusou
      expect([cents, res.status]).toEqual([cents, 200])
      const body = (await res.json()) as {
        payer_costs?: { installments: number; installment_amount: number }[]
      }[]
      const cost = body[0]?.payer_costs?.find((c) => c.installments === plan.count)
      expect([cents, Math.round((cost?.installment_amount ?? NaN) * 100)]).toEqual([
        cents,
        plan.installmentCents,
      ])
    }
  }, 60_000)

  // Só relatório, nunca reprova: as parcelas sem juros que a conta de teste oferece hoje para
  // o total com frete (a loja promete até `PAYMENT.maxInstallments` sem juros).
  test('registra as parcelas sem juros que a conta de teste oferece (só relatório)', async () => {
    try {
      const url = new URL('https://api.mercadopago.com/v1/payment_methods/installments')
      url.searchParams.set('amount', String(cardCents() / 100))
      url.searchParams.set('payment_method_id', CARD.brand)
      url.searchParams.set('bin', CARD.number.slice(0, 6))
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN!.trim()}` },
      })
      const body = (await res.json()) as {
        payer_costs?: { installments: number; installment_rate: number }[]
      }[]
      const costs = Array.isArray(body) ? (body[0]?.payer_costs ?? []) : []
      const free = costs.filter((c) => c.installment_rate === 0).map((c) => c.installments)
      const all = costs.map((c) => `${c.installments}x ${c.installment_rate}%`).join(', ')
      process.stderr.write(
        `[sandbox] parcelas (HTTP ${res.status}) sem juros: [${free.join(', ')}]; todas: ${all}\n`,
      )
    } catch (error) {
      process.stderr.write(`[sandbox] parcelas: consulta falhou (${(error as Error)?.name})\n`)
    }
  })
})
