import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'
import { CARD_PAUSED } from '@/lib/checkout/cardMessages'
import { resetRateLimiters } from '@/lib/rateLimit'
import { ATTEMPT_CUTOFF_MS } from '@/lib/checkout/deadline'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { chargeFor, PaymentError } from '@/payments/mercadopago/amount'
import { ACCOUNT_RETRY_MS, resetMercadoPagoAccountCheck } from '@/payments/mercadopago/account'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type {
  MercadoPagoGateway,
  GatewayCreateInput,
  PaymentResponse,
} from '@/payments/mercadopago/client'
import { CONFIRMING_WAIT_MS } from '@/components/Checkout/paymentRefusal'
import { markArrival } from '@/payments/mercadopago/initiateGuard'
import type { CheckoutDeps } from '@/payments/mercadopago/initiatePayment'
import { PREVIOUS_ATTEMPT_GRACE_MS, settlePayment } from '@/payments/mercadopago/settle'
import type { Cart, Shipping as ShippingDoc, Transaction, User } from '@/payload-types'

import { checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import {
  clearPaymentJobs,
  queuedOtherPix,
  queuedOwnerAlerts,
  runOtherPixJobs,
} from '../helpers/paymentQueue'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

/**
 * Iniciar pagamento: valor do banco, transação `pending` criada antes do pagamento,
 * idempotência pela transação, Pix com desconto e validade de 1 h, erros em PT-BR.
 */
let payload: Payload
const startedAt = new Date()
let productID: number
/** A cliente logada que paga (compra só com conta, D-0036): dona dos carrinhos dos testes. */
let buyer: User
const BUYER_EMAIL = `comprador-${Date.now()}@exemplo.com.br`
const CPF = '12345678909'
/** Preço do único produto dos carrinhos daqui. */
const PRICE_CENTS = 5000

type Call = {
  body: GatewayCreateInput
  key: string
  /** Identificação do aparelho (cabeçalho X-Meli-Session-Id). */
  meliSessionId?: string
  txStatusAtCall?: string
  /** Meio de pagamento já gravado na transação quando o pagamento chega ao MP. */
  txMethodAtCall?: string | null
}
let calls: Call[]
let fail: Error | null
/** Roda dentro da criação no MP falso, antes da resposta (o que acontece no meio dela). */
let duringCreate: ((reference: string | undefined) => Promise<void>) | null
/** A validade que o MP falso devolve na criação de um Pix (por padrão, daqui a 1 h). */
let pixExpiry: () => string | undefined
/** O que o MP falso troca na resposta da criação de um Pix (ex.: criado sem código, P-1106). */
let createdPix: Partial<PaymentResponse> | null
// O mesmo para o cartão: o MP devolve um cartão com a forma da order sem código (defensivo).
let createdCard: Partial<PaymentResponse> | null = null
/** Busca por `external_reference` no MP (reconciliação da tentativa anterior do carrinho). */
let searched: string[]
/** A data da tentativa que cada busca recebeu (a janela da busca fica em volta dela). */
let searchedAt: string[]
let search: (reference: string) => Promise<{ status?: string; payment_method_id?: string }[]>
/** Leitura de um pagamento no MP (cartão antigo sem confirmação do webhook). */
let gotten: string[]
let getPaid: (id: string) => Promise<Partial<PaymentResponse>>
/** Cancelamento de um pagamento no MP (Pix antigo trocado por um pagamento novo). */
let cancelPaid: (id: string) => Promise<Partial<PaymentResponse>>
/** Chamadas ao MP na ordem em que chegaram: `get:<id>`, `cancel:<id>`, `create:<referência>`, `conta`. */
let events: string[]
/** A conta do MP (`GET /users/me`) que o MP falso devolve: a real da loja por padrão. */
let account: () => Promise<unknown>

const CARD_OUTCOME: Record<string, { status: string; detail: string }> = {
  tok_rejected: { status: 'rejected', detail: 'cc_rejected_other_reason' },
  tok_cancelled: { status: 'cancelled', detail: 'by_collector' },
  // O desafio do 3DS (D-0039): a order `action_required`/`pending_challenge`, lida como pendente.
  tok_challenge: { status: 'pending', detail: 'pending_challenge' },
  tok_challenge_no_url: { status: 'pending', detail: 'pending_challenge' },
  // Em processamento no MP (análise): a resposta não fecha; a recusa, se vier, chega depois.
  tok_in_review: { status: 'in_process', detail: 'pending_review_manual' },
  tok_contingency: { status: 'in_process', detail: 'pending_contingency' },
}
/** A URL do desafio que o MP falso devolve (`fromOrder` só a passa se for do Mercado Pago). */
const CHALLENGE_URL =
  'https://www.mercadopago.com.br/auth/card/validation/pages/remedies/teste?display_mode=self_hosted'

/**
 * O id da order que o MP falso cria para cada chave de idempotência (a referência da
 * tentativa): a mesma chave dá a mesma order, e cada rodada ids novos (o id do pagamento é
 * único no banco, P-1123, e uma rodada abortada pode deixar tentativas para trás).
 */
const RUN = Date.now()
const createdIds = new Map<string, string>()
const paymentIdOf = (key: string): string => {
  if (!createdIds.has(key)) createdIds.set(key, `${RUN}${createdIds.size}`)
  return createdIds.get(key)!
}

const fakeGateway = (): MercadoPagoGateway => ({
  async createPayment(body, key, opts) {
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { 'mercadopago.reference': { equals: body.external_reference } },
    })
    events.push(`create:${body.external_reference}`)
    calls.push({
      body,
      key,
      meliSessionId: opts?.meliSessionId,
      txStatusAtCall: docs.length === 1 ? docs[0]!.status : undefined,
      txMethodAtCall: docs.length === 1 ? docs[0]!.mercadopago?.paymentMethodId : undefined,
    })
    await duringCreate?.(body.external_reference)
    if (fail) throw fail
    const pix = body.payment_method_id === 'pix'
    // Cartão que o MP recusa ou cancela já na resposta (201 com status final).
    const final = CARD_OUTCOME[body.token ?? '']
    return {
      id: paymentIdOf(key),
      status: final?.status ?? (pix ? 'pending' : 'approved'),
      status_detail: final?.detail ?? (pix ? 'pending_waiting_transfer' : 'accredited'),
      payment_method_id: body.payment_method_id,
      date_of_expiration: pix ? pixExpiry() : undefined,
      ...(body.token === 'tok_challenge' ? { challenge_url: CHALLENGE_URL } : {}),
      point_of_interaction: pix
        ? {
            transaction_data: {
              qr_code: 'copia-e-cola',
              qr_code_base64: 'aW1n',
              ticket_url: 'https://mp/ticket',
            },
          }
        : undefined,
      ...(pix && createdPix ? createdPix : {}),
      ...(!pix && createdCard ? createdCard : {}),
    } as never
  },
  async getPayment(id) {
    gotten.push(id)
    events.push(`get:${id}`)
    return getPaid(id) as never
  },
  async cancelPayment(id) {
    events.push(`cancel:${id}`)
    return cancelPaid(id) as never
  },
  async getAccount() {
    events.push('conta')
    return account()
  },
  async searchPayments(reference, attemptCreatedAt) {
    searched.push(reference)
    searchedAt.push(new Date(attemptCreatedAt).toISOString())
    return search(reference) as never
  },
})

/** Vezes que o adaptador montou o cliente do MP (0 = nem chegou ao Mercado Pago). */
let gatewayBuilt: number
/** Resposta da Cloudflare ao `siteverify` falso: aceita por padrão. */
let siteverify: () => Promise<Response>
/** Corpos (segredo, token, IP) que chegaram ao `siteverify` falso. */
let siteverified: Record<string, string>[]

const VIACEP = 'http://viacep.teste'
const ME = 'http://melhorenvio.teste'
/** URLs que a cotação do frete chamou (ViaCEP e Melhor Envio falsos). */
let quoted: string[]
/** ViaCEP falso: o CEP das fixtures (`checkoutData`) é São Paulo/SP. */
let viaCep: () => Response
/** Melhor Envio falso: PAC R$ 18,27 e SEDEX R$ 23,50 (o frete visto das fixtures). */
let melhorEnvio: () => Response
const meService = (id: number, price = id === 1 ? '18.27' : '23.50') => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price,
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
})

/** Dependências do checkout sem rede: Turnstile, ViaCEP e Melhor Envio falsos. */
const checkoutDeps = (): CheckoutDeps => ({
  fetch: (async (_url: string, init: RequestInit) => {
    siteverified.push(Object.fromEntries(new URLSearchParams(init.body as URLSearchParams)))
    return siteverify()
  }) as unknown as typeof fetch,
  now: () => new Date(),
  turnstileSecret: 'segredo-do-teste',
  quote: {
    fetch: (async (url: string) => {
      const href = String(url)
      quoted.push(href)
      if (href.startsWith(VIACEP)) return viaCep()
      if (href.startsWith(ME)) return melhorEnvio()
      throw new Error(`URL inesperada no teste: ${href}`)
    }) as unknown as typeof fetch,
    melhorEnvio: { token: 'x', baseUrl: ME, contactEmail: 'loja@exemplo.com.br' },
    viaCepBaseUrl: VIACEP,
    now: new Date(),
  },
})

const adapter = mercadoPagoAdapter({
  gateway: () => {
    gatewayBuilt++
    return fakeGateway()
  },
  checkoutDeps,
})

async function initiate(
  paymentData: unknown,
  items: { product: number; variant?: number; quantity: number }[] = [
    { product: productID, quantity: 2 },
  ],
) {
  const cart = await payload.create({
    collection: 'carts',
    data: { customer: buyer.id, items, currency: 'BRL' },
  })
  return initiateOn(cart, paymentData)
}

/** A dona do carrinho, como o login a põe no `req` (com os papéis); sem dona, ninguém logado. */
async function ownerOf(cart: Cart): Promise<User | null> {
  const id = typeof cart.customer === 'object' ? cart.customer?.id : cart.customer
  return id ? payload.findByID({ collection: 'users', id, depth: 0, overrideAccess: true }) : null
}

/** Token de teste do Turnstile (o `siteverify` falso aceita qualquer um). */
const TURNSTILE_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX'

/**
 * O que a tela manda além do pagamento, válido por padrão: contato, entrega, frete
 * visto, total dos produtos visto, token do Turnstile, o código do clique e, no cartão, o
 * CPF do titular.
 * O teste sobrescreve (`campo: undefined` tira o campo). Corpo que não é objeto vai
 * como está.
 */
function withCheckout(paymentData: unknown, seenProductsCents: number): unknown {
  if (!paymentData || typeof paymentData !== 'object') return paymentData
  const data = paymentData as Record<string, unknown>
  const payment = data.payment as Record<string, unknown> | undefined
  const { contact, delivery, shipping } = checkoutData()
  return {
    contact,
    delivery,
    shipping: { service: shipping.service, seenCents: shipping.cents },
    seenProductsCents,
    turnstileToken: TURNSTILE_TOKEN,
    // Um código novo por "Pagar", como a tela (`crypto.randomUUID`).
    click: crypto.randomUUID(),
    ...data,
    ...(payment?.method === 'card' && !('holderCpf' in payment)
      ? { payment: { ...payment, holderCpf: CPF } }
      : {}),
  }
}

/** Nova tentativa de pagamento no mesmo carrinho (cliente apertou "pagar" de novo). */
/**
 * O `initiate` do adaptador como o plugin o chama: com a dona do carrinho logada (`user`, por
 * padrão a do carrinho; `null` = ninguém logado) e o `customerEmail` que o plugin tira dela.
 */
/** O que o teste faz no `req` antes do initiate (ex.: a chegada marcada pelo envelope). */
let beforeInitiate: ((req: PayloadRequest) => void) | undefined

async function initiateOn(
  cart: Cart,
  paymentData: unknown,
  headers: Record<string, string> = {},
  billingAddress: unknown = {},
  user?: User | null,
) {
  const who = user === undefined ? await ownerOf(cart) : user
  const req = await createLocalReq(who ? { user: who } : {}, payload)
  req.headers = new Headers(headers)
  beforeInitiate?.(req)
  // Total dos produtos que a tela mostrou: o do carrinho, ao preço de quando ele foi montado.
  const units = (cart.items ?? []).reduce((sum, item) => sum + item.quantity, 0)
  req.data = withCheckout(paymentData, units * PRICE_CENTS) as Record<string, unknown>
  const result = await adapter.initiatePayment({
    data: {
      cart: cart as never,
      currency: 'BRL',
      customerEmail: who?.email ?? '',
      billingAddress: billingAddress as never,
    },
    req,
    transactionsSlug: 'transactions',
  })
  const txs = await payload.find({
    collection: 'transactions',
    depth: 0,
    where: { cart: { equals: cart.id } },
  })
  return { result, txs: txs.docs, cart }
}

let shippingBefore: ShippingDoc

beforeAll(async () => {
  payload = await getPayload({ config })
  buyer = await payload.create({
    collection: 'users',
    data: { email: BUYER_EMAIL, password: 'senha-de-teste', roles: ['customer'] },
  })
  // A cotação lê o painel "Frete": CEP de origem e os dois serviços ligados.
  shippingBefore = await payload.findGlobal({ slug: 'shipping', depth: 0, overrideAccess: true })
  await payload.updateGlobal({
    slug: 'shipping',
    data: { originCep: '09010000', handlingDays: 2, services: ['pac', 'sedex'] },
  })
  const photo = await fakeMedia(payload)
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: photo }],
        title: 'Vela de sete dias',
        slug: `vela-7-${startedAt.getTime()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 3,
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
      },
    })
  ).id
})

/** O formato do erro do banco (`DrizzleQueryError`): nome `Error`, parâmetros na mensagem, código em `cause`. */
const databaseError = (code: string) =>
  Object.assign(new Error('Failed query: update …\nparams: cliente@exemplo.com.br'), {
    cause: Object.assign(new Error('banco indisponível'), { code }),
  })

/** A gravação que fecha a transação como `failed` (a recusa do MP na criação) falha uma vez. */
function failFailedWrite(error: Error) {
  const updateOne = payload.db.updateOne.bind(payload.db)
  let failed = false
  vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
    if (!failed && args.collection === 'transactions' && args.data.status === 'failed') {
      failed = true
      throw error
    }
    return updateOne(args)
  })
}

/** A gravação do pagamento na transação (depois do createPayment) falha uma vez. */
function failPaymentWrite(error: Error) {
  const updateOne = payload.db.updateOne.bind(payload.db)
  let failed = false
  vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
    const mp = (args.data as { mercadopago?: { paymentId?: unknown } }).mercadopago
    if (!failed && args.collection === 'transactions' && mp?.paymentId) {
      failed = true
      throw error
    }
    return updateOne(args)
  })
}

beforeEach(() => {
  gatewayBuilt = 0
  siteverify = async () => Response.json({ success: true })
  siteverified = []
  quoted = []
  viaCep = () => Response.json({ cep: '01310-100', localidade: 'São Paulo', uf: 'SP' })
  melhorEnvio = () => Response.json([meService(1), meService(2)])
  calls = []
  fail = null
  duringCreate = null
  createdPix = null
  createdCard = null
  pixExpiry = () => new Date(Date.now() + 60 * 60_000).toISOString()
  searched = []
  searchedAt = []
  search = async () => []
  gotten = []
  getPaid = async () => {
    throw new Error('não usado aqui')
  }
  events = []
  account = async () => ({ id: 123456, site_id: 'MLB', tags: ['normal'] })
  // O MP cancela o Pix pendente da transação com esse id (`by_collector`: quem cancelou foi a loja).
  cancelPaid = async (id) => {
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      limit: 1,
      where: { 'mercadopago.paymentId': { equals: id } },
    })
    const tx = docs[0]!
    return {
      id,
      status: 'cancelled',
      status_detail: 'by_collector',
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'pix',
    }
  }
})
afterEach(() => vi.restoreAllMocks())

// o global é um só no banco de teste: devolve o que estava lá (nunca salvo: sem linha)
afterAll(async () => {
  if (!shippingBefore.createdAt) {
    const adapter = payload.db as unknown as PostgresAdapter
    await adapter.drizzle.delete(adapter.tables.shipping!)
  } else {
    const { originCep, handlingDays, services } = shippingBefore
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('iniciar pagamento no Mercado Pago', () => {
  test('Pix: transação pending antes do pagamento, referência própria da tentativa, desconto e validade de 1 h', async () => {
    const before = Date.now()
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(txs).toHaveLength(1)
    const tx = txs[0]!
    expect(calls).toHaveLength(1)
    const { body, key, txStatusAtCall } = calls[0]!
    expect(txStatusAtCall).toBe('pending')
    // Referência própria (UUID) gravada na transação: dev e o banco de teste usam as mesmas
    // credenciais do MP e geram os mesmos ids seriais; o id da transação colidiria entre ambientes.
    const reference = tx.mercadopago?.reference
    expect(reference).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(body.external_reference).toBe(reference)
    expect(key).toBe(reference)
    expect(body.payment_method_id).toBe('pix')
    expect(body.transaction_amount).toBe(118.5) // 2 × R$ 50,00 com 5% + SEDEX R$ 23,50 cheio
    // Qualidade do MP: nome na fatura do cartão e itens do pedido (antifraude).
    expect(body.statement_descriptor).toBe('LOJA 7 TOCO')
    expect(body.additional_info?.items).toEqual([
      {
        id: String(productID),
        title: 'Vela de sete dias',
        quantity: 2,
        unit_price: 50,
        category_id: 'others',
      },
      // Frete como item próprio: o MP não tem campo de frete na criação do pagamento.
      {
        id: 'frete-sedex',
        title: 'Frete Correios SEDEX',
        quantity: 1,
        unit_price: 23.5,
        category_id: 'others',
      },
    ])
    expect(body.payer).toMatchObject({
      email: BUYER_EMAIL,
      identification: { type: 'CPF', number: CPF },
    })
    // A validade não vai como data no pedido: a tradução manda a duração (orderMapping.ts),
    // e a data do pedido antigo mudaria a cada repetição da chamada.
    expect(body).not.toHaveProperty('date_of_expiration')
    expect(body).not.toHaveProperty('max_installments')
    expect(tx).toMatchObject({
      status: 'pending',
      amount: 11850,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
    })
    expect(tx.mercadopago?.paymentId).toBe(paymentIdOf(calls[0]!.key))
    // Retrato do item: nome e preço unitário (centavos, sem o desconto do Pix) da compra.
    expect(
      tx.items?.map((i) => ({
        product: i.product,
        quantity: i.quantity,
        title: i.title,
        unitPrice: i.unitPrice,
      })),
    ).toEqual([{ product: productID, quantity: 2, title: 'Vela de sete dias', unitPrice: 5000 }])
    expect(result).toMatchObject({
      transactionID: tx.id,
      paymentID: paymentIdOf(calls[0]!.key),
      status: 'pending',
      pix: {
        qrCode: 'copia-e-cola',
        qrCodeBase64: 'aW1n',
        ticketUrl: 'https://mp/ticket',
        expiresAt: expect.any(String),
        // O valor que este Pix cobra (o da tentativa): o QR o mostra, não o resumo da tela.
        totalCents: 11850,
      },
      // O prazo gravado neste Pix (o da recotação do servidor): a tela o grava, como no Pix
      // reaberto, para o F5 não mandar outro prazo e cancelar este Pix.
      days: {
        prazoMin: tx.shipping!.minDays,
        prazoMax: tx.shipping!.maxDays,
        chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    })
    // A validade mostrada é a que o Mercado Pago devolveu (aqui, 1 h depois da criação).
    const expires = Date.parse((result as unknown as { pix: { expiresAt: string } }).pix.expiresAt)
    expect(expires - before).toBeGreaterThanOrEqual(60 * 60_000 - 5_000)
    expect(expires - before).toBeLessThanOrEqual(60 * 60_000 + 60_000)
  })

  test('retrato do item com variação: a tentativa grava o nome da variação (decisão 4 da parte 5)', async () => {
    const s = `${RUN}-${Math.random()}`.replace('.', '')
    const cor = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${s}`, label: 'Cor' },
      context: { disableRevalidate: true },
    })
    const branca = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor.id, label: 'Branca', value: `branca-${s}` },
      context: { disableRevalidate: true },
    })
    const photo = await fakeMedia(payload)
    const product = await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: photo }],
        title: 'Vela de sete dias',
        slug: `vela-cor-${s}`,
        _status: 'published',
        ...shippingData(),
        enableVariants: true,
        variantTypes: [cor.id],
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
      },
      context: { disableRevalidate: true },
    })
    const variant = await payload.create({
      collection: 'variants',
      data: {
        product: product.id,
        options: [branca.id],
        inventory: 3,
        priceInBRLEnabled: true,
        priceInBRL: PRICE_CENTS,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const { txs } = await initiate(PIX, [{ product: product.id, variant: variant.id, quantity: 1 }])
    expect(txs).toHaveLength(1)
    expect(txs[0]!.items?.map((i) => ({ title: i.title, variantTitle: i.variantTitle }))).toEqual([
      { title: 'Vela de sete dias', variantTitle: 'Cor: Branca' },
    ])
  })

  test('Pix: a validade mostrada é a data que o Mercado Pago devolveu, como veio', async () => {
    pixExpiry = () => '2031-03-04T05:06:07.000-04:00'
    const { result } = await initiate(PIX)
    expect(result).toMatchObject({ pix: { expiresAt: '2031-03-04T05:06:07.000-04:00' } })
  })

  test('Pix: sem a validade na resposta do Mercado Pago, vale a calculada aqui (agora + 1 h)', async () => {
    pixExpiry = () => undefined
    const before = Date.now()
    const { result } = await initiate(PIX)
    const expires = Date.parse((result as unknown as { pix: { expiresAt: string } }).pix.expiresAt)
    expect(expires - before).toBeGreaterThanOrEqual(60 * 60_000 - 5_000)
    expect(expires - before).toBeLessThanOrEqual(60 * 60_000 + 60_000)
  })

  test('prazo visto falso (99 dias) não muda nada: a transação grava o prazo que o servidor recotou', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 99 },
    })
    expect(result).toMatchObject({ status: 'pending' })
    expect(txs[0]!.shipping).toMatchObject({
      service: 'sedex',
      cents: 2350,
      minDays: 3,
      maxDays: 4,
    })
  })

  test('prazo recotado maior que o visto → 409 frete_mudou, nada criado no MP nem no banco', async () => {
    const { result, txs } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 2350, seenMaxDays: 2 },
    })
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_mudou' })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('frete de R$ 0,00: nenhum item de frete vai ao MP, e o valor cobrado é só o dos produtos', async () => {
    melhorEnvio = () => Response.json([meService(1), meService(2, '0.00')])
    const { result } = await initiate({
      ...PIX,
      shipping: { service: 'sedex', seenCents: 0 },
    })
    expect(result).toMatchObject({ status: 'pending' })
    const { body } = calls[0]!
    expect(body.transaction_amount).toBe(95) // 2 × R$ 50,00 com 5%, sem frete
    expect(body.additional_info?.items).toEqual([
      {
        id: String(productID),
        title: 'Vela de sete dias',
        quantity: 2,
        unit_price: 50,
        category_id: 'others',
      },
    ])
  })

  test('endereço de cobrança vindo do navegador não é gravado: o checkout só grava a entrega conferida', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const { result, txs } = await initiateOn(
      cart,
      PIX,
      {},
      {
        city: 'Texto qualquer do navegador',
        addressLine1: 'Rua X',
        country: 'BR',
      },
    )
    expect(result).toMatchObject({ status: 'pending' })
    expect(JSON.stringify(txs[0]!.billingAddress ?? {})).not.toContain('Texto qualquer')
    expect(txs[0]!.delivery).toMatchObject({ city: checkoutData().delivery.city })
  })

  test('cartão: total com frete sem desconto, parcelas pedidas e token; o emissor nunca vai ao Mercado Pago', async () => {
    const { result, txs } = await initiate({
      payment: {
        method: 'card',
        token: 'tok_1',
        paymentMethodID: 'master',
        issuerID: '24',
        installments: 3,
      },
      payer: { cpf: CPF },
    })
    const { body } = calls[0]!
    expect(body).toMatchObject({
      transaction_amount: 123.5, // 2 × R$ 50,00 + SEDEX R$ 23,50, sem desconto
      installments: 3,
      // O máximo sem juros para o valor (`installmentPlan`): vai na order (P-1125).
      max_installments: 3,
      token: 'tok_1',
      payment_method_id: 'master',
    })
    expect(body).not.toHaveProperty('date_of_expiration')
    // O emissor não tem campo na API de Orders e saiu do contrato: não vai.
    expect(body).not.toHaveProperty('issuer_id')
    expect(txs[0]).toMatchObject({ amount: 12350, status: 'pending' })
    expect(result).not.toHaveProperty('pix')
  })

  test('histórico: a criação e a resposta do MP entram com a origem `pagamento`, e as parcelas pedidas ficam na tentativa (P-1130)', async () => {
    const { txs } = await initiate({
      payment: { method: 'card', token: 'tok_1', paymentMethodID: 'master', installments: 3 },
      payer: { cpf: CPF },
    })
    const tx = txs[0]!
    expect(tx.mercadopago?.installments).toBe(3)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(
      docs.map(({ source, status, mpStatus, statusDetail, paymentId }) => ({
        source,
        status,
        mpStatus,
        statusDetail,
        paymentId,
      })),
    ).toEqual([
      {
        source: 'pagamento',
        status: 'pending',
        mpStatus: null,
        statusDetail: null,
        paymentId: null,
      },
      {
        source: 'pagamento',
        status: 'pending',
        mpStatus: 'approved',
        statusDetail: 'accredited',
        paymentId: paymentIdOf(calls[0]!.key),
      },
    ])
  })

  test('histórico: o MP recusa já na resposta → o evento do fechamento, com a origem `pagamento`', async () => {
    const { txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_rejected' },
    })
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: txs[0]!.id } },
    })
    expect(docs.at(-1)).toMatchObject({
      source: 'pagamento',
      status: 'failed',
      mpStatus: 'rejected',
      statusDetail: 'cc_rejected_other_reason',
    })
  })

  test.each([
    ['Pix', { payment: { method: 'pix' } }, 'pending', undefined],
    [
      'cartão recusado',
      {
        payment: {
          method: 'card',
          token: 'tok_rejected',
          paymentMethodID: 'visa',
          installments: 1,
        },
      },
      'rejected',
      'banco',
    ],
  ])(
    'resposta do initiate traz reference e, na recusa, só a categoria do motivo (%s): a tela consulta o estado e escolhe a mensagem',
    async (_, paymentData, status, recusa) => {
      const { result, txs } = await initiate({ ...paymentData, payer: { cpf: CPF } })
      expect(result).toMatchObject({
        message: 'Pagamento iniciado.',
        reference: txs[0]!.mercadopago!.reference,
        status,
      })
      // O `status_detail` cru fica na tentativa (P-1132).
      expect(result).not.toHaveProperty('statusDetail')
      if (recusa) expect(result).toMatchObject({ recusa })
      else expect(result).not.toHaveProperty('recusa')
    },
  )

  test.each([
    [
      'parcelas acima do permitido',
      {
        payment: { method: 'card', token: 't', paymentMethodID: 'visa', installments: 4 },
        payer: { cpf: CPF },
      },
      'parcelas',
    ],
    ['CPF inválido', { payment: { method: 'pix' }, payer: { cpf: '11111111111' } }, 'CPF'],
    ['método desconhecido', { payment: { method: 'boleto' }, payer: { cpf: CPF } }, 'pagamento'],
  ])('%s: erro em PT-BR, nada criado, MP não chamado', async (_, data, word) => {
    const { result, txs } = await initiate(data)
    expect(result).toMatchObject({ error: true })
    expect(String(result.message)).toContain(word)
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  const card = { method: 'card', token: 't', paymentMethodID: 'visa', installments: 1 }
  const CARD_DATA = 'Não foi possível ler os dados do cartão. Confira e tente de novo.'
  const INSTALLMENTS = 'Número de parcelas indisponível para este valor.'
  const METHOD = 'Forma de pagamento indisponível. Escolha Pix ou cartão.'
  const INVALID = 'Dados de pagamento inválidos.'
  test.each([
    ['sem payment', { payer: { cpf: CPF } }, METHOD],
    ['payment vazio', { payment: {}, payer: { cpf: CPF } }, METHOD],
    ['cartão sem token', { payment: { ...card, token: '' }, payer: { cpf: CPF } }, CARD_DATA],
    [
      'cartão sem bandeira',
      { payment: { ...card, paymentMethodID: '' }, payer: { cpf: CPF } },
      CARD_DATA,
    ],
    // Corpo forjado: a tentativa ficaria gravada como Pix (`isCard` decide por esse campo).
    [
      'cartão com "pix" como bandeira',
      { payment: { ...card, paymentMethodID: 'pix' }, payer: { cpf: CPF } },
      INVALID,
    ],
    [
      'parcelas em texto',
      { payment: { ...card, installments: '3' }, payer: { cpf: CPF } },
      INSTALLMENTS,
    ],
    [
      'parcelas fracionadas',
      { payment: { ...card, installments: 1.5 }, payer: { cpf: CPF } },
      INSTALLMENTS,
    ],
    ['sem payer', { payment: { method: 'pix' } }, 'Informe o CPF.'],
    ['payer sem CPF', { payment: { method: 'pix' }, payer: {} }, 'Informe o CPF.'],
    [
      'CPF inválido',
      { payment: { method: 'pix' }, payer: { cpf: '123' } },
      'Informe um CPF válido (11 números).',
    ],
    ['CPF em número', { payment: { method: 'pix' }, payer: { cpf: 12345678909 } }, INVALID],
    ['payer em texto', { payment: { method: 'pix' }, payer: 'x' }, INVALID],
    ['corpo vazio', null, INVALID],
  ])('%s: 400 com mensagem em PT-BR (nada do zod em inglês)', async (_, data, message) => {
    const { result, txs } = await initiate(data)
    expect(result).toMatchObject({ error: true, status: 400, message })
    expect(String(result.message)).not.toMatch(
      /\b(expected|received|invalid|too small|too big|required|input)\b/i,
    )
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  // Compra só com conta (D-0036, R1): quem paga é a cliente logada, com o carrinho da conta.
  // A recusa vem antes do anti-robô, do frete e do Mercado Pago, e nada é gravado.
  describe('compra só com conta', () => {
    const LOGIN = 'Entre ou cadastre-se para finalizar a compra.'
    const NOT_YOURS = 'Este carrinho não é o da sua conta. Atualize a página para continuar.'
    const person = (roles: User['roles']) =>
      payload.create({
        collection: 'users',
        data: {
          email: `r1-${Date.now()}-${Math.random()}@exemplo.com.br`,
          password: 'senha-de-teste',
          roles,
        },
      })
    const cartOf = (customer?: number) =>
      payload.create({
        collection: 'carts',
        data: {
          ...(customer ? { customer } : {}),
          items: [{ product: productID, quantity: 1 }],
          currency: 'BRL',
        },
      })
    /** Nada aconteceu: sem tentativa, sem Turnstile, sem cotação e sem Mercado Pago. */
    const nothingDone = (txs: unknown[]) => {
      expect(txs).toHaveLength(0)
      expect(siteverified).toHaveLength(0)
      expect(quoted).toHaveLength(0)
      expect(calls).toHaveLength(0)
      expect(gatewayBuilt).toBe(0)
    }

    test('sem login (carrinho de convidado) → 401 `login`', async () => {
      const { result, txs } = await initiateOn(await cartOf(), PIX, {}, {}, null)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('sem login, com o carrinho de uma conta → 401 `login`', async () => {
      const { result, txs } = await initiateOn(await cartOf(buyer.id), PIX, {}, {}, null)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('logada com o carrinho de convidado (achado pelo segredo) → 403 `conta`', async () => {
      const { result, txs } = await initiateOn(await cartOf(), PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('logada com o carrinho de outra conta → 403 `conta`', async () => {
      const other = await person(['customer'])
      const { result, txs } = await initiateOn(await cartOf(other.id), PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('conta com o e-mail ainda não confirmado (D-0047), com o carrinho dela → 401 `login`', async () => {
      // Ela não entra antes do código; se uma sessão escapasse, o pagamento recusa mesmo assim.
      const pending = await person(['customer'])
      await payload.db.updateOne({
        collection: 'users',
        id: pending.id,
        data: { emailUnconfirmed: true },
      })
      const user = await payload.findByID({ collection: 'users', id: pending.id })
      const { result, txs } = await initiateOn(await cartOf(pending.id), PIX, {}, {}, user)
      expect(result).toEqual({ error: true, status: 401, message: LOGIN, code: 'login' })
      nothingDone(txs)
    })

    test('admin sem o papel de cliente, com o carrinho dele → 403 `conta`', async () => {
      // `admin` só: o 1º usuário do banco já existe (a compradora), então o papel fica o pedido.
      const admin = await person(['admin'])
      expect(admin.roles).toEqual(['admin'])
      const { result, txs } = await initiateOn(await cartOf(admin.id), PIX)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      nothingDone(txs)
    })

    test('o e-mail do pedido é o da conta, nunca o que veio no corpo', async () => {
      const cart = await cartOf(buyer.id)
      const req = await createLocalReq({ user: buyer }, payload)
      req.headers = new Headers()
      req.data = withCheckout(PIX, PRICE_CENTS) as Record<string, unknown>
      const result = await adapter.initiatePayment({
        data: {
          cart: cart as never,
          currency: 'BRL',
          customerEmail: 'digitado@exemplo.com.br',
          billingAddress: {} as never,
        },
        req,
        transactionsSlug: 'transactions',
      })
      expect(result).toMatchObject({ status: 'pending' })
      expect(calls[0]!.body.payer).toMatchObject({ email: BUYER_EMAIL })
      const [tx] = (
        await payload.find({
          collection: 'transactions',
          depth: 0,
          where: { cart: { equals: cart.id } },
        })
      ).docs
      expect(tx!.customer).toBe(buyer.id)
      expect(tx!.customerEmail ?? null).toBeNull()
    })

    test('a dona trocada entre a conferência e a trava → 403 `conta`, nada criado', async () => {
      const cart = await cartOf(buyer.id)
      const other = await person(['customer'])
      const findOne = payload.db.findOne.bind(payload.db)
      // Logo depois de `buyerOf` conferir a dona, o carrinho passa para outra conta.
      vi.spyOn(payload.db, 'findOne').mockImplementationOnce(async (args) => {
        const found = await findOne(args)
        await payload.db.updateOne({
          collection: 'carts',
          where: { id: { equals: cart.id } },
          data: { customer: other.id },
        })
        return found
      })
      const { result, txs } = await initiateOn(cart, PIX, {}, {}, buyer)
      expect(result).toEqual({ error: true, status: 403, message: NOT_YOURS, code: 'conta' })
      expect(txs).toHaveLength(0)
      expect(calls).toHaveLength(0)
    })
  })

  test('sem estoque: erro em PT-BR, nada criado', async () => {
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } }, [
      { product: productID, quantity: 4 },
    ])
    expect(result).toMatchObject({
      error: true,
      message: 'Estoque insuficiente para um item do carrinho.',
    })
    expect(txs).toHaveLength(0)
  })

  test.each([
    [400, 'pedido inválido'],
    [401, 'credencial recusada'],
    // Recusa do cartão que o gateway não conseguiu ler: a order existe, recusada, sem cobrança.
    [402, 'pagamento recusado, sem o motivo'],
    // Só chega aqui com 429 em todas as chamadas: o gateway troca por um erro sem status
    // quando alguma chamada ficou sem resposta (a order poderia existir).
    [429, 'limite de chamadas em todas as chamadas'],
  ])(
    'MP recusou o pedido (%d, %s: nada foi cobrado lá): transação failed e mensagem sem detalhe interno',
    async (status) => {
      fail = Object.assign(new Error('detalhe interno do MP: token TEST-xyz'), { status })
      const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
      expect(txs[0]?.status).toBe('failed')
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      })
      expect(JSON.stringify(result)).not.toContain('detalhe interno')
    },
  )

  test('MP recusou e gravar failed também falhou: resposta igual, log com o erro original e o da gravação', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    failFailedWrite(new TypeError('banco indisponível'))
    const log = vi.spyOn(payload.logger, 'error')
    const { result } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).toContain('RangeError')
    expect(logged).toContain('TypeError')
    expect(logged).not.toContain('recusa do MP')
  })

  test('MP recusou e gravar failed falhou no banco: os dois logs levam o nome e o código do erro, sem a mensagem', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    failFailedWrite(databaseError('57P01'))
    const log = vi.spyOn(payload.logger, 'error')
    const { txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao marcar a transação como failed',
        transactionID: txs[0]!.id,
        errorName: 'Error',
        code: '57P01',
      },
      {
        msg: 'Falha ao criar pagamento no Mercado Pago',
        transactionID: txs[0]!.id,
        errorName: 'RangeError',
      },
    ])
  })

  test('MP recusou, mas a tentativa já saiu de pendente no meio da criação: fica como está (P-1153)', async () => {
    fail = Object.assign(new RangeError('recusa do MP'), { status: 400 })
    duringCreate = async (reference) => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { 'mercadopago.reference': { equals: reference } },
        data: { status: 'cancelled' },
      })
    }
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ error: true, status: 502 })
    expect(txs[0]?.status).toBe('cancelled')
  })

  test('MP criou o pagamento e a gravação no banco falhou com 4xx do Payload: transação fica pending (o webhook acha pela referência)', async () => {
    failPaymentWrite(Object.assign(new Error('validação do Payload'), { status: 400 }))
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(calls).toHaveLength(1) // o MP recebeu e criou
    expect(txs[0]?.status).toBe('pending')
    expect(result).toMatchObject({ error: true, status: 502 })
    // Pix: o cliente não viu o QR e pode tentar de novo; não é "sendo confirmado".
    expect(result).not.toHaveProperty('code')
    expect(result).not.toHaveProperty('details')
  })

  test('cartão: MP aprovou e a gravação no banco falhou → 502 `confirmando` (NÃO pagar de novo) com a referência desta tentativa (a tela espera por ela)', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const { result, txs } = await initiate(CARD)
    expect(calls).toHaveLength(1)
    expect(txs[0]?.status).toBe('pending')
    // Corpo inteiro: a mensagem manda não pagar de novo (nunca "tente de novo").
    expect(result).toEqual({
      error: true,
      status: 502,
      code: 'confirmando',
      details: { reference: txs[0]!.mercadopago!.reference },
      transactionID: txs[0]!.id,
      message:
        'Seu pagamento foi recebido pelo Mercado Pago, mas houve uma falha ao registrá-lo aqui. Não pague de novo: o pedido será confirmado em instantes.',
    })
  })

  // Auditoria do checkout, item 2.6: depois de uma recusa (nada cobrado), "foi recebido" é falso.
  test.each([
    ['recusou', 'tok_rejected'],
    ['cancelou', 'tok_cancelled'],
  ])(
    'cartão: MP %s e a gravação no banco falhou → 502 `confirmando` com "sendo confirmado", nunca "recebido"',
    async (_, token) => {
      failPaymentWrite(new Error('banco indisponível'))
      const { result, txs } = await initiate({ ...CARD, payment: { ...CARD.payment, token } })
      expect(calls).toHaveLength(1)
      expect(txs[0]?.status).toBe('pending')
      expect(result).toEqual({
        error: true,
        status: 502,
        code: 'confirmando',
        details: { reference: txs[0]!.mercadopago!.reference },
        transactionID: txs[0]!.id,
        message: CONFIRMING,
      })
    },
  )

  test('cartão com o desafio do 3DS e a gravação no banco falhou → a resposta traz o desafio, como sem a falha (a cliente não espera 40 min por nada)', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_challenge' },
    })
    expect(calls).toHaveLength(1)
    // A tentativa segue pendente, sem o id: o estado da compra a acha pela referência.
    expect(txs[0]).toMatchObject({ status: 'pending' })
    expect(txs[0]?.mercadopago?.paymentId).toBeFalsy()
    expect(result).toEqual({
      message: 'Pagamento iniciado.',
      transactionID: txs[0]!.id,
      paymentID: paymentIdOf(calls[0]!.key),
      reference: txs[0]!.mercadopago!.reference,
      status: 'pending',
      desafio: { url: CHALLENGE_URL },
    })
    // A falha da gravação segue no log, só com a tentativa e o erro.
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Pagamento criado no Mercado Pago, mas não registrado na transação',
        transactionID: txs[0]!.id,
      }),
    )
  })

  // Sem a página do banco e com a gravação falhando: nada foi cobrado, então nunca "recebido";
  // o desafio vai sem página, como sem a falha (P-1190).
  test('desafio do 3DS sem URL e a gravação no banco falhou → o desafio sem página e o alerta, nunca "recebido"', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, token: 'tok_challenge_no_url' },
    })
    expect(result).toEqual({
      message: 'Pagamento iniciado.',
      transactionID: txs[0]!.id,
      paymentID: paymentIdOf(calls[0]!.key),
      reference: txs[0]!.mercadopago!.reference,
      status: 'pending',
      desafio: {},
    })
    expect(logError).toHaveBeenCalledWith({
      msg: 'ALERTA: desafio do 3DS sem URL do Mercado Pago: a cliente não o vê',
      transactionID: txs[0]!.id,
    })
  })

  test('webhook pegou a transação antes de o initiate gravar a resposta do MP → o initiate não desfaz o que o webhook gravou', async () => {
    const updateOne = payload.db.updateOne.bind(payload.db)
    let raced = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      const mp = (args.data as { mercadopago?: { paymentId?: unknown } }).mercadopago
      if (!raced && args.collection === 'transactions' && mp?.paymentId) {
        raced = true
        // O webhook achou a transação pela referência e começou a liquidar.
        await updateOne({
          collection: 'transactions',
          where: { 'mercadopago.reference': { equals: calls[0]!.body.external_reference } },
          data: { status: 'processing', mercadopago: { paymentId: paymentIdOf(calls[0]!.key) } },
          options: { atomic: true },
        })
      }
      return updateOne(args)
    })
    const { result, txs } = await initiate(CARD)
    expect(raced).toBe(true)
    const paymentID = paymentIdOf(calls[0]!.key)
    expect(result).toMatchObject({ message: 'Pagamento iniciado.', paymentID })
    expect(txs[0]).toMatchObject({ status: 'processing', mercadopago: { paymentId: paymentID } })
  })

  test.each([
    ['409 (conflito de idempotência: a repetição do SDK achou o pagamento)', 409],
    ['423 (chave de idempotência travada)', 423],
  ])('MP respondeu %s: o pagamento pode existir, transação fica pending', async (_, status) => {
    fail = Object.assign(new Error('idempotência'), { status })
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(txs[0]?.status).toBe('pending')
    expect(result).toMatchObject({ error: true, status: 502 })
  })

  test.each([
    // O `MPConnectionError` do SDK (rede, tempo esgotado) traz `status: 0`.
    ['queda de rede ou tempo esgotado (status 0, como o SDK lança)', { status: 0 }],
    ['erro do servidor do MP (500)', { status: 500 }],
    ['servidor do MP fora (503)', { status: 503 }],
    // O erro do gateway quando uma chamada ficou sem resposta e a última foi recusada,
    // quando o teto estourou ou quando o sucesso veio sem o id.
    ['erro sem status nenhum', {}],
  ])(
    'MP sem resposta definitiva (%s: o pagamento pode existir lá): transação fica pending para o webhook',
    async (_name, extra) => {
      fail = Object.assign(new Error('fetch failed'), extra)
      const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
      expect(txs[0]?.status).toBe('pending')
      expect(txs[0]?.mercadopago?.paymentId ?? null).toBeNull()
      // Repetir é seguro: a próxima tentativa reconcilia esta antes de cobrar de novo.
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível confirmar o pagamento. Aguarde um instante e tente de novo.',
      })
    },
  )

  // A tela espera o "sendo confirmado" do cartão mais que o servidor espera antes de conferir a
  // tentativa (decisão do dono, 07/12/2026: 2 min 30 s); só então "Conferir".
  test('a espera do "sendo confirmado" na tela (Pix e cartão) passa da espera do servidor antes de conferir a tentativa anterior, com 30 s de folga', () => {
    expect(CONFIRMING_WAIT_MS).toBeGreaterThanOrEqual(PREVIOUS_ATTEMPT_GRACE_MS + 30_000)
  })

  // A recusa do MP na criação (4xx fora de 409/423/424): nada foi cobrado lá, "tente de novo"
  // é seguro.
  test.each([
    ['402 (cartão recusado)', 402],
    ['400 (pedido inválido)', 400],
    ['429 (muitas chamadas)', 429],
  ])(
    'cartão recusado na criação (%s) → a tentativa fecha e a tela pode tentar de novo, sem "sendo confirmado"',
    async (_name, status) => {
      fail = Object.assign(new Error('recusado'), { status })
      const { result, txs } = await initiate(CARD)
      expect(txs[0]?.status).toBe('failed')
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      })
      expect(result).not.toHaveProperty('code')
    },
  )

  // Decisão do dono (07/12/2026): no cartão sem resposta do MP, nunca "tente de novo" (pode ter
  // cobrado): "sendo confirmado" com a referência, e a tela espera por esta tentativa.
  test.each([
    ['queda de rede ou tempo esgotado (status 0)', { status: 0 }],
    ['erro do servidor do MP (500)', { status: 500 }],
    ['servidor do MP fora (503)', { status: 503 }],
    ['409 (a repetição do SDK achou a order já criada)', { status: 409 }],
    ['423 (chave de idempotência travada)', { status: 423 }],
    ['424 (a order da chave falhou noutra chamada)', { status: 424 }],
    ['erro sem status nenhum', {}],
  ])(
    'cartão sem resposta definitiva do MP (%s) → "sendo confirmado" com a referência, nunca "tente de novo"',
    async (_name, extra) => {
      fail = Object.assign(new Error('fetch failed'), extra)
      const { result, txs } = await initiate(CARD)
      expect(txs[0]?.status).toBe('pending')
      expect(result).toEqual({
        error: true,
        status: 502,
        message: CONFIRMING,
        code: 'confirmando',
        details: { reference: txs[0]!.mercadopago!.reference },
      })
    },
  )

  test('erro antes de chamar o MP (banco fora do ar) → "Não foi possível iniciar o pagamento", MP não chamado', async () => {
    const create = payload.create.bind(payload)
    vi.spyOn(payload, 'create').mockImplementation((async (args: Parameters<typeof create>[0]) => {
      if (args.collection === 'transactions') throw new Error('banco indisponível')
      return create(args)
    }) as never)
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({
      error: true,
      status: 502,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
  })

  test('confirmação pelo navegador está desligada: o pedido nasce no webhook', async () => {
    const req = await createLocalReq({}, payload)
    await expect(
      adapter.confirmOrder({
        data: {},
        req,
        finalizeOrder: async () => ({}),
        transactionsSlug: 'transactions',
      } as never),
    ).rejects.toThrow(PaymentError)
  })
})

const PIX = { payment: { method: 'pix' }, payer: { cpf: CPF } }
const CARD = {
  payment: { method: 'card', token: 'tok_1', paymentMethodID: 'master', installments: 1 },
  payer: { cpf: CPF },
}
// Sem prometer e-mail: a loja só manda e-mail de pedido na etapa 12.
const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
const IN_PROGRESS =
  'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
const PURCHASED = 'Este carrinho já foi comprado.'
// Texto do dono (07/12/2026): o carrinho segue recusado, então "tente de novo" não resolve.
const UNCONFIRMED = 'Estamos conferindo seu pagamento anterior. Não pague de novo.'
/**
 * As 2 recusas de tentativa em curso, com o `code` que a tela lê (sem ele, ela manda ao
 * carrinho) e a referência da tentativa que está em curso (a tela espera por ela). Corpo
 * inteiro: nenhum outro campo sai na resposta.
 */
const refusedConfirming = (reference: string) => ({
  error: true,
  status: 409,
  message: CONFIRMING,
  code: 'confirmando',
  details: { reference },
})
const refusedInProgress = (reference: string) => ({
  error: true,
  status: 409,
  message: IN_PROGRESS,
  code: 'em_andamento',
  details: { reference },
})
// Texto do dono (17/12/2026, P-1106): o Pix criado sem código ainda (o MP o gera depois).
const PIX_GENERATING =
  'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.'
const refusedGenerating = (reference: string) => ({
  error: true,
  status: 409,
  message: PIX_GENERATING,
  code: 'pix_gerando',
  details: { reference },
})
/**
 * A order do Pix criada sem código ainda (`processing`/`in_process`, medida no sandbox: P-1106),
 * como a tradução a entrega (`awaiting_code`).
 */
const GENERATING = {
  status: 'in_process',
  status_detail: 'in_process',
  awaiting_code: true as const,
}

/** Envelhece a transação pela Local API (sem relógio falso): "criada há `minutes` min". */
async function age(id: number, minutes: number) {
  await payload.update({
    collection: 'transactions',
    id,
    data: { createdAt: new Date(Date.now() - minutes * 60_000).toISOString() },
  })
}

/** 1ª tentativa (Pix, salvo outro pedido) em que o MP não respondeu: transação `pending` sem `paymentId`. */
let unseenSeq = 0
type Read = Record<string, unknown>
async function unansweredAttempt(minutesAgo: number, paymentData: unknown = PIX) {
  fail = new Error('fetch failed')
  const first = await initiate(paymentData)
  fail = null
  const old = first.txs[0]!
  expect(old.status).toBe('pending')
  expect(old.mercadopago?.paymentId ?? null).toBeNull()
  await age(old.id, minutesAgo)
  return { cart: first.cart, old }
}

describe('nova tentativa no mesmo carrinho: sem cobrança em dobro', () => {
  test('(a) MP não respondeu à 1ª tentativa e, 2 min depois, a busca mostra o pagamento aprovado → lê o pagamento, cria o pedido agora, 409 "já comprado", MP cobrado uma vez só', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old } = await unansweredAttempt(3)
    const paymentId = String(Date.now())
    search = async () => [{ id: paymentId, status: 'approved', payment_method_id: 'pix' }]
    // Liquida só pelo pagamento lido (getPayment), nunca pelo resultado da busca.
    getPaid = async () => ({
      id: paymentId,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    try {
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1) // só a 1ª tentativa chegou ao MP
      expect(searched).toEqual([old.mercadopago!.reference])
      // A busca olha em volta da data da tentativa (3 min atrás), não de agora.
      expect(searchedAt).toEqual([
        (await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })).createdAt,
      ])
      expect(gotten).toEqual([paymentId])
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      expect(txs[0]!.mercadopago?.paymentId).toBe(paymentId)
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('tentativa sem resposta há mais de 2 min e a busca acha o Pix dela sendo gerado (sem código ainda) → 409 `pix_gerando`, nada cancelado nem criado (P-1106)', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => [{ id: String(Date.now()), payment_method_id: 'pix', ...GENERATING }]
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedGenerating(old.mercadopago!.reference!))
    expect(gotten).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('tentativa sem resposta e a busca acha um Pix sendo gerado e um cartão em análise → 409 "sendo confirmado"', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => [
      { id: String(Date.now()), payment_method_id: 'pix', ...GENERATING },
      {
        id: String(Date.now() + 1),
        status: 'in_process',
        status_detail: 'pending_review_manual',
        payment_method_id: 'master',
      },
    ]
    const { result } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
  })

  /**
   * Tentativa sem resposta há 3 min cuja busca acha 2 pagamentos aprovados; o MP falso
   * responde por cada um com `read` (o padrão: aprovado, com o valor e a referência dela).
   */
  async function twoApprovedFound() {
    const { cart, old } = await unansweredAttempt(3)
    const [first, second] = [String(Date.now()), String(Date.now() + 1)]
    search = async () => [first, second].map((id) => ({ id, status: 'approved' }))
    const approved = (id: string): Partial<PaymentResponse> => ({
      id,
      status: 'approved',
      status_detail: 'accredited',
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    const ordersOf = async () =>
      (
        await payload.find({
          collection: 'orders',
          depth: 0,
          where: { transactions: { equals: old.id } },
        })
      ).totalDocs
    return { cart, old, first, second, approved, ordersOf }
  }
  const READ_FAILED = Object.assign(new Error('fetch failed: cliente@exemplo.com.br'), {
    cause: { code: 'ECONNRESET' },
  })
  const APPLY_FAILED_LOG = 'Falha ao aplicar o pagamento aprovado achado pela referência'

  test.each([
    ['o 1º vira pedido e a leitura do 2º falha', 'second'],
    ['a leitura do 1º falha e o 2º vira pedido', 'first'],
  ] as const)(
    'a busca acha 2 aprovados, %s → 409 "já comprado" (o pedido existe), a falha vai ao log só com ids, nome e código do erro',
    async (_, broken) => {
      const inventory = (await payload.findByID({ collection: 'products', id: productID }))
        .inventory
      const found = await twoApprovedFound()
      const { cart, old, approved, ordersOf } = found
      getPaid = async (id) => {
        if (id === found[broken]) throw READ_FAILED
        return approved(id)
      }
      const logError = vi.spyOn(payload.logger, 'error')
      try {
        const { result, txs } = await initiateOn(cart, PIX)
        expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
        expect(gotten).toEqual([found.first, found.second])
        expect(calls).toHaveLength(1) // só a 1ª tentativa chegou ao MP
        expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
        expect(await ordersOf()).toBe(1)
        expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
          {
            msg: APPLY_FAILED_LOG,
            transactionID: old.id,
            paymentId: found[broken],
            errorName: 'Error',
            code: 'ECONNRESET',
          },
        ])
      } finally {
        await payload.update({ collection: 'products', id: productID, data: { inventory } })
      }
    },
  )

  test('a busca acha 2 aprovados, o 1º vira pedido e aplicar o 2º falha (banco) → 409 "já comprado"', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, first, second, approved, ordersOf } = await twoApprovedFound()
    getPaid = async (id) => approved(id)
    // O 2º pagamento não acha tentativa livre pelo `paymentId`: a consulta dele falha.
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(async (args) => {
      if (JSON.stringify(args.where).includes(second)) throw databaseError('57P01')
      return find(args as never) as never
    })
    const logError = vi.spyOn(payload.logger, 'error')
    try {
      const { result } = await initiateOn(cart, PIX)
      expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([first, second])
      expect(calls).toHaveLength(1)
      expect(await ordersOf()).toBe(1)
      expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: APPLY_FAILED_LOG,
          transactionID: old.id,
          paymentId: second,
          errorName: 'Error',
          code: '57P01',
        },
      ])
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('a busca acha 2 aprovados e as 2 leituras falham → 503, as 2 falhas no log, nenhum pedido, nada criado: a antiga continua pending', async () => {
    const { cart, old, first, second, ordersOf } = await twoApprovedFound()
    getPaid = async () => {
      throw READ_FAILED
    }
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
    expect(gotten).toEqual([first, second])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    expect(await ordersOf()).toBe(0)
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual(
      [first, second].map((paymentId) => ({
        msg: APPLY_FAILED_LOG,
        transactionID: old.id,
        paymentId,
        errorName: 'Error',
        code: 'ECONNRESET',
      })),
    )
  })

  test.each([
    ['busca vazia', []],
    ['só pagamentos recusados ou cancelados', [{ status: 'rejected' }, { status: 'cancelled' }]],
    // Estornado ou contestado e devolvido: o dinheiro voltou ao cliente.
    ['só pagamentos estornados', [{ status: 'refunded' }, { status: 'charged_back' }]],
  ])(
    '(b) tentativa antiga sem resposta e %s → a antiga fecha como failed e a nova é criada',
    async (_, found) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => found
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(result).not.toHaveProperty('error')
      expect(calls).toHaveLength(2)
      const fresh = txs.find((t) => t.id !== old.id)!
      expect(fresh.status).toBe('pending')
      expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
    },
  )

  // Pix pendente que o cliente nunca viu (a resposta da criação se perdeu): cancelado no MP
  // antes de fechar a tentativa (P-1127). Ninguém tem o QR dele, mas ele não fica aberto lá.
  describe('(b) tentativa antiga sem resposta e um Pix pendente na busca', () => {
    const NETWORK = () => Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    /**
     * A tentativa sem resposta, a busca que acha um Pix pendente dela e a leitura do MP, que
     * começa pendente; `now(...)` muda o que as próximas leituras devolvem (um `Error`: falha).
     */
    const unseenPix = async () => {
      const { cart, old } = await unansweredAttempt(3)
      const paymentId = `${RUN}u${++unseenSeq}`
      search = async () => [{ id: paymentId, status: 'pending', payment_method_id: 'pix' }]
      const read = (status: string, detail: string) => ({
        id: paymentId,
        status,
        status_detail: detail,
        transaction_amount: old.amount! / 100,
        currency_id: 'BRL',
        external_reference: old.mercadopago!.reference!,
        payment_method_id: 'pix',
      })
      let state: object | Error = read('pending', 'pending_waiting_transfer')
      getPaid = async () => {
        if (state instanceof Error) throw state
        return state
      }
      const now = (next: object | Error) => (state = next)
      return { cart, old, paymentId, read, now }
    }

    test('lido e cancelado no MP: a antiga fecha cancelada com o id dele, e a nova é criada', async () => {
      const { cart, old, paymentId, read } = await unseenPix()
      cancelPaid = async () => read('cancelled', 'by_collector')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(events.filter((e) => !e.startsWith('create:'))).toEqual([
        `get:${paymentId}`,
        `cancel:${paymentId}`,
      ])
      expect(calls).toHaveLength(2)
      expect(txs.find((t) => t.id === old.id)).toMatchObject({
        status: 'cancelled',
        mercadopago: { paymentId },
      })
    })

    test('o cancelamento falha e a nova leitura também: alerta no log, a antiga fecha como failed e a nova é criada', async () => {
      const { cart, old, paymentId, now } = await unseenPix()
      cancelPaid = async () => {
        now(NETWORK())
        throw NETWORK()
      }
      const logError = vi.spyOn(payload.logger, 'error')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ status: 'pending' })
      expect(events).toContain(`cancel:${paymentId}`)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
      expect(logError).toHaveBeenCalledWith({
        msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        transactionID: old.id,
      })
    })

    test('pago no instante do cancelamento: vira o pedido, 409 "já comprado" e nada novo cobrado', async () => {
      const inventory = (await payload.findByID({ collection: 'products', id: productID }))
        .inventory
      const { cart, old, read, now } = await unseenPix()
      cancelPaid = async () => {
        now(read('approved', 'accredited'))
        throw Object.assign(new Error('order já paga'), { status: 409 })
      }
      try {
        const { result, txs } = await initiateOn(cart, PIX)
        expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
        expect(calls).toHaveLength(1)
        expect(txs.find((t) => t.id === old.id)!.status).toBe('succeeded')
      } finally {
        await payload.update({ collection: 'products', id: productID, data: { inventory } })
      }
    })

    test('aprovado no MP com outro valor (sem pedido aqui): 503 e nada novo cobrado', async () => {
      const { cart, old, read, now } = await unseenPix()
      cancelPaid = async () => {
        now({ ...read('approved', 'accredited'), transaction_amount: 1 })
        throw Object.assign(new Error('order já paga'), { status: 409 })
      }
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })

    test('em análise no cancelamento: 409 "sendo confirmado" e nada novo cobrado', async () => {
      const { cart, old, read } = await unseenPix()
      cancelPaid = async () => read('in_process', 'in_review')
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({
        error: true,
        status: 409,
        message: CONFIRMING,
        code: 'confirmando',
      })
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })

    test.each([
      ['a leitura falha', () => NETWORK()],
      ['a leitura aponta outra referência', (r: Read) => ({ ...r, external_reference: 'outra' })],
      ['a leitura já não está pendente', (r: Read) => ({ ...r, status: 'in_process' })],
    ])('%s: nada cancelado, 503 e nada novo cobrado', async (_, change) => {
      const { cart, old, read, now } = await unseenPix()
      now(change(read('pending', 'pending_waiting_transfer')))
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
      expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
      expect(calls).toHaveLength(1)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    })
  })

  // A busca vazia depois da espera fecha a tentativa como "sem cobrança" (decisão do dono,
  // 05/12/2026: manter e medir o atraso da busca em produção). Se o Mercado Pago demorar
  // mais que a espera para achar uma order, isso cobraria duas vezes: o alerta no log mostra
  // cada vez que aconteceu, só com o id da transação (nada do pagador nem do cartão, e nunca
  // a referência, que abre o estado da compra e a Confirmação).
  const EMPTY_SEARCH_LOG =
    'Tentativa anterior fechada sem cobrança: a busca no Mercado Pago voltou vazia'
  const alerts = (log: { mock: { calls: unknown[][] } }) =>
    log.mock.calls
      .map(([entry]) => entry)
      .filter((entry) => (entry as { msg?: string }).msg === EMPTY_SEARCH_LOG)

  test.each([
    ['busca vazia', [], true],
    ['só pagamentos recusados', [{ status: 'rejected' }], false],
  ])(
    '(b) tentativa antiga sem resposta e %s: alerta no log só quando ela fecha por busca vazia',
    async (_, found, alerted) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => found
      const log = vi.spyOn(payload.logger, 'error')
      await initiateOn(cart, PIX)
      expect(alerts(log)).toEqual(
        alerted ? [{ msg: EMPTY_SEARCH_LOG, transactionID: old.id, via: 'novo pagamento' }] : [],
      )
      // fechada: só a busca vazia leva o motivo próprio (nunca uma recusa; dono, 07/12/2026)
      const closed = await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })
      expect(closed.status).toBe('failed')
      expect(closed.mercadopago?.statusDetail ?? null).toBe(alerted ? 'nao_encontrado_no_mp' : null)
    },
  )

  test('(b) busca vazia, mas o webhook mudou a tentativa antes de ela fechar: nada fecha e nenhum alerta', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        data: { status: 'processing' },
      })
      return []
    }
    const log = vi.spyOn(payload.logger, 'error')
    await initiateOn(cart, PIX)
    expect(alerts(log)).toEqual([])
  })

  // Revisão do G10a-5: a mesma trava do fechamento na consulta do estado (ainda sem id).
  test('(b) busca vazia, mas o webhook gravou o id do pagamento antes de ela fechar: nada fecha, o detalhe real fica e nenhum alerta', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: old.id } },
        // Id novo a cada rodada: o id do pagamento é único no banco (P-1123).
        data: {
          mercadopago: { paymentId: `ORD-DO-WEBHOOK-${Date.now()}`, statusDetail: 'in_process' },
        },
      })
      return []
    }
    const log = vi.spyOn(payload.logger, 'error')
    await initiateOn(cart, PIX)
    expect(alerts(log)).toEqual([])
    const after = await payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })
    expect(after.status).not.toBe('failed')
    expect(after.mercadopago?.statusDetail).toBe('in_process')
  })

  test('(c) busca no MP falhou → 503, nenhuma transação nova, a antiga continua pending', async () => {
    const { cart, old } = await unansweredAttempt(3)
    search = async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } })
    }
    const log = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({
      error: true,
      status: 503,
      message: UNCONFIRMED,
    })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    // Só o id da transação, o nome e o código do erro.
    expect(log.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao buscar a tentativa anterior no Mercado Pago',
        transactionID: old.id,
        errorName: 'Error',
        code: 'ECONNRESET',
      },
    ])
  })

  test('(d) tentativa anterior sem resposta há menos de 2 min → 409 com a referência dela, sem buscar nem cobrar', async () => {
    const { cart, old } = await unansweredAttempt(1)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual(refusedInProgress(old.mercadopago!.reference!))
    expect(searched).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test('tentativa anterior recente sem referência (anterior à referência própria) → 409 "em andamento" sem `details`, nada criado', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const old = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 5000,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
      },
    })
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual({ error: true, status: 409, message: IN_PROGRESS, code: 'em_andamento' })
    expect(calls).toHaveLength(0)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test.each([
    ['Pix', PIX, 'pix'],
    ['cartão', CARD, 'master'],
  ])(
    '%s: a transação já leva o meio pedido quando o pagamento vai ao MP (antes da resposta)',
    async (_, paymentData, method) => {
      await initiate(paymentData)
      expect(calls.map((c) => c.txMethodAtCall)).toEqual([method])
    },
  )

  test('cartão cobrado no MP e não registrado aqui (502 "não pague de novo") → a tentativa seguinte recebe 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    failPaymentWrite(new Error('banco indisponível'))
    const first = await initiate(CARD)
    expect(first.result).toMatchObject({ error: true, status: 502, code: 'confirmando' })
    expect(first.txs[0]!.mercadopago?.paymentId ?? null).toBeNull()
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(searched).toEqual([]) // há menos de 2 min: o webhook ainda deve chegar
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[first.txs[0]!.id, 'pending']])
  })

  test('cartão sem resposta do MP (rede) há menos de 2 min → 409 "sendo confirmado": não se sabe se o MP recebeu o cartão', async () => {
    const { cart, old } = await unansweredAttempt(1, CARD)
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(searched).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })

  test('cartão sem resposta do MP há mais de 2 min e a busca não acha cobrança → a antiga fecha como failed e a nova é criada (a busca decide, como antes)', async () => {
    const { cart, old } = await unansweredAttempt(3, CARD)
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    expect(searched).toEqual([old.mercadopago!.reference])
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
  })

  test('transação anterior em processing (webhook liquidando) → 409 "sendo confirmado" com a referência dela, nada criado', async () => {
    const first = await initiate(PIX)
    await payload.update({
      collection: 'transactions',
      id: first.txs[0]!.id,
      data: { status: 'processing' },
    })
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('cartão anterior pending com paymentId (em análise no MP) → 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    const first = await initiate(CARD)
    expect(first.txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { paymentMethodId: 'master' },
    })
    const { result, txs } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(gotten).toEqual([]) // há menos de 2 min: o webhook ainda deve chegar
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('novo pagamento cancela o Pix antigo antes de criar: Pix com QR mostrado agora (< 2 min) e pendente no MP → lido, cancelado no MP e só então o novo é criado', async () => {
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    const fresh = txs.find((t) => t.id !== old.id)!
    expect(events).toEqual([
      `get:${paymentId}`,
      `cancel:${paymentId}`,
      `create:${fresh.mercadopago!.reference}`,
    ])
    expect(searched).toEqual([])
    // Fechado pela resposta do cancelamento, como o webhook faria: nunca dois Pix pagáveis.
    expect(txs.find((t) => t.id === old.id)).toMatchObject({
      status: 'cancelled',
      mercadopago: { statusDetail: 'by_collector' },
    })
    expect(txs).toHaveLength(2)
  })

  test('Pix anterior com QR mostrado agora (< 2 min) e o MP diz aprovado (webhook atrasado) → pedido criado agora, 409 "já comprado", cartão não cobrado', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
      expect(orders.docs[0]!.stockIssue ?? null).toBeNull()
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  // Status desconhecido (novo no MP) conta como cobrança: na dúvida, não cobra.
  test.each([['authorized'], ['in_process'], ['in_mediation'], ['pending'], ['novo_status']])(
    'busca mostra cartão %s (em cobrança, ainda não aprovado) → 409 "sendo confirmado" com a referência da tentativa anterior, nada criado',
    async (status) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => [{ status, payment_method_id: 'master' }]
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    },
  )

  test.each([
    ['recusado', 'tok_rejected', 'rejected', 'failed', 'cc_rejected_other_reason'],
    ['cancelado', 'tok_cancelled', 'cancelled', 'cancelled', 'by_collector'],
  ])(
    'cartão %s já na resposta do MP → transação fechada, e a nova tentativa com outro cartão segue',
    async (_, token, mpStatus, closedAs, detail) => {
      const first = await initiate({ ...CARD, payment: { ...CARD.payment, token } })
      // Resposta ao navegador igual à de antes: o status do MP.
      expect(first.result).toMatchObject({ message: 'Pagamento iniciado.', status: mpStatus })
      expect(first.txs[0]).toMatchObject({
        status: closedAs,
        mercadopago: { paymentMethodId: 'master', statusDetail: detail },
      })
      const { result, txs } = await initiateOn(first.cart, CARD)
      expect(result).toMatchObject({ status: 'approved' })
      expect(result).not.toHaveProperty('error')
      expect(calls).toHaveLength(2)
      expect(txs).toHaveLength(2)
    },
  )

  test('tentativa anterior sem referência (anterior à referência própria) → 503, nada criado', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const old = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        amount: 5000,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
      },
    })
    await age(old.id, 3)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({
      error: true,
      status: 503,
      message: UNCONFIRMED,
    })
    expect(searched).toEqual([]) // busca sem referência traria pagamentos de outras compras
    expect(calls).toHaveLength(0)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  // A troca pending → failed não acontece; quem decide é o createAttempt, pelo estado atual.
  test.each([
    ['liquidando (processing)', 'processing', refusedConfirming],
    // "já comprado" segue sem `code` nem referência: a tela manda ao carrinho
    ['aprovou (succeeded)', 'succeeded', () => ({ error: true, status: 409, message: PURCHASED })],
  ] as const)(
    'webhook pegou a tentativa antiga durante a busca e a %s → 409 com a mensagem certa, nada criado',
    async (_, status, refusal) => {
      const { cart, old } = await unansweredAttempt(3)
      search = async () => {
        await payload.update({ collection: 'transactions', id: old.id, data: { status } })
        return []
      }
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusal(old.mercadopago!.reference!))
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, status]])
    },
  )

  test('clique duplo: 2 tentativas ao mesmo tempo no mesmo carrinho, sem tentativa anterior → o MP é chamado 1 vez e a outra recebe 409', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    // Pior caso: as duas leem as tentativas do carrinho antes de qualquer uma criar a sua.
    const find = payload.find.bind(payload)
    let arrived = 0
    let release!: () => void
    const both = new Promise<void>((resolve) => (release = resolve))
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      const result = await find(args)
      if (attemptsQuery(args) && arrived < 2) {
        if (++arrived === 2) release()
        await both
      }
      return result
    }) as never)
    // O mesmo clique nas duas (a marca do carrinho deixa passar o próprio código): é a trava
    // do carrinho na criação que segura a 2ª. Com cliques diferentes, a marca recusa antes
    // ("marca de pagamento em andamento", abaixo).
    const click = crypto.randomUUID()
    const results = (
      await Promise.all([
        initiateOn(cart, { ...CARD, click }),
        initiateOn(cart, { ...CARD, click }),
      ])
    ).map((r) => r.result as { error?: boolean; status?: number; message?: string })
    expect(arrived).toBe(2)
    expect(calls).toHaveLength(1)
    const refused = results.filter((r) => r.error)
    expect(refused).toHaveLength(1)
    expect(refused[0]!.status).toBe(409)
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { cart: { equals: cart.id } },
    })
    expect(docs).toHaveLength(1)
    // A recusa aponta para a tentativa que passou (a única criada).
    const winner = docs[0]!.mercadopago!.reference!
    expect([refusedInProgress(winner), refusedConfirming(winner)]).toContainEqual(refused[0])
  })

  test.each([
    ['o carrinho ficou comprado', 'cart'],
    ['a transação anterior ficou paga', 'transaction'],
  ])(
    'webhook aprovou a tentativa anterior durante a reconciliação (%s) → 409 "já comprado", sem cobrar de novo',
    async (_, what) => {
      // QR já mostrado e ainda pendente no MP: a reconciliação o cancelaria e seguiria.
      const { cart, old } = await recentPix({
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
      })
      const readPending = getPaid
      let paid = false
      // Logo depois de o MP dizer "pendente" à reconciliação, o webhook aprova a anterior.
      getPaid = async (id) => {
        const payment = await readPending(id)
        paid = true
        await (what === 'cart'
          ? payload.db.updateOne({
              collection: 'carts',
              where: { id: { equals: cart.id } },
              data: { purchasedAt: new Date().toISOString() },
              options: { atomic: true },
            })
          : payload.db.updateOne({
              collection: 'transactions',
              where: { id: { equals: old.id } },
              data: { status: 'succeeded' },
              options: { atomic: true },
            }))
        return payment
      }
      const { result, txs } = await initiateOn(cart, CARD)
      expect(paid).toBe(true)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => t.id)).toEqual([old.id])
    },
  )

  test('cartão anterior em análise há mais de 2 min (webhook perdido) e o MP diz aprovado → pedido criado agora, 409 "já comprado", sem cobrar de novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await staleCard({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('cartão anterior em análise há mais de 2 min e o MP diz recusado → a anterior fecha como failed e a nova tentativa segue', async () => {
    const { cart, old } = await staleCard({
      status: 'rejected',
      status_detail: 'cc_rejected_other_reason',
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(result).not.toHaveProperty('error')
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('failed')
  })

  test('cartão anterior em análise há mais de 2 min e o MP diz que continua em análise → 409 "sendo confirmado" com a referência dele, nada criado', async () => {
    const { cart, old, paymentId } = await staleCard({
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('tentativa anterior com resposta do MP e sem o meio de pagamento gravado, em análise há mais de 2 min → 409 "sendo confirmado" com a referência dela, nada criado', async () => {
    const { cart, old, paymentId } = await staleCard({
      status: 'in_process',
      status_detail: 'pending_review_manual',
    })
    // Só o `paymentId`: com resposta do MP e sem o meio, a tentativa conta como cartão.
    const { mercadopago } = await payload.update({
      collection: 'transactions',
      id: old.id,
      data: { mercadopago: { ...old.mercadopago, paymentId, paymentMethodId: null } },
    })
    expect(mercadopago).toMatchObject({ paymentId, reference: old.mercadopago!.reference })
    expect(mercadopago?.paymentMethodId ?? null).toBeNull()
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('Pix anterior com QR mostrado há mais de 2 min e o MP diz aprovado (webhook perdido) → pedido criado agora, 409 "já comprado", sem cobrar de novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await stalePix({
      status: 'approved',
      status_detail: 'accredited',
    })
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(gotten).toEqual([paymentId])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  // Dinheiro recebido sem pedido (o `settlePayment` não aplica o aprovado): nem "já
  // comprado", nem cobrança nova por cima. O carrinho fica recusado enquanto ele existir.
  test.each([
    [
      'Pix com QR mostrado agora (< 2 min), valor diferente',
      () => recentPix({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado agora (< 2 min), moeda diferente',
      () => recentPix({ ...APPROVED, currency_id: 'USD' }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado há mais de 2 min, valor diferente',
      () => stalePix({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
    [
      'Pix com QR mostrado agora (< 2 min), referência de outra transação',
      () => recentPix({ ...APPROVED, external_reference: crypto.randomUUID() }),
      'Pagamento do MP aponta para outra transação',
    ],
    [
      'cartão em análise há mais de 2 min, valor diferente',
      () => staleCard({ ...APPROVED, transaction_amount: 1 }),
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ],
  ])(
    'tentativa anterior aprovada no MP e sem pedido aqui (%s) → 503 "não conseguimos confirmar", nunca "já comprado": nada criado nem cobrado, o erro no log, e o clique seguinte recebe o mesmo 503',
    async (_, previous, logged) => {
      const { cart, old, paymentId } = await previous()
      const logError = vi.spyOn(payload.logger, 'error')
      events = []
      for (const click of [1, 2]) {
        const { result, txs } = await initiateOn(cart, CARD)
        expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
        // Só a leitura: nenhum `cancel:` nem `create:` (o cartão novo não foi cobrado).
        expect(events).toEqual(Array(click).fill(`get:${paymentId}`))
        expect(calls).toHaveLength(1) // só a tentativa de antes chegou ao MP
        expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
        // O valor diferente marca a tentativa (passo 2.5): o alerta vai ao log uma vez só, e o
        // aviso ao dono entra na fila. A referência de outra transação não marca nada: a cada leitura.
        const once = logged !== 'Pagamento do MP aponta para outra transação'
        expect(logError.mock.calls.map(([entry]) => entry)).toEqual(
          Array(once ? 1 : click).fill({ msg: logged, paymentId, transactionID: old.id }),
        )
      }
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(0)
    },
  )

  test('Pix anterior aprovado no MP e o webhook cria o pedido entre a leitura e a aplicação daqui (transação já liquidada) → 409 "já comprado", um pedido só, nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old } = await recentPix(APPROVED)
    const readApproved = getPaid
    getPaid = async (id) => {
      const approved = await readApproved(id)
      // O webhook chega logo depois da leitura e fica com a transação.
      const settled = await settlePayment(
        await createLocalReq({}, payload),
        approved as PaymentResponse,
      )
      expect(settled).toBe('order-created')
      return approved
    }
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('Pix anterior com QR mostrado há mais de 2 min e o MP diz que continua pendente → cancelado no MP e a nova tentativa segue (novo QR)', async () => {
    const { cart, old, paymentId } = await stalePix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(result).not.toHaveProperty('error')
    expect(gotten).toEqual([paymentId])
    expect(events).toContain(`cancel:${paymentId}`)
    expect(calls).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
  })

  test('Pix anterior com QR mostrado agora (< 2 min) e a consulta ao MP falhou → 503, cartão não cobrado, nada criado', async () => {
    const { cart, old, paymentId } = await recentPix(new Error('fetch failed'))
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({
      error: true,
      status: 503,
      message: UNCONFIRMED,
    })
    expect(gotten).toEqual([paymentId])
    expect(calls).toHaveLength(1) // só o Pix chegou ao MP
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('2 Pix anteriores com QR mostrado, um aprovado e a leitura do outro falhou → o aprovado vira pedido, 409 "já comprado", cartão não cobrado', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const second = await initiateOn(cart, PIX) // 2º QR do mesmo carrinho
    // Dois QR pendentes ao mesmo tempo (dados de antes do cancelamento): o 2º cancelou o 1º.
    await payload.update({ collection: 'transactions', id: old.id, data: { status: 'pending' } })
    const found = second.txs.find((t) => t.id !== old.id)!
    // id próprio (o MP falso devolve sempre o mesmo): o settle acha a transação por ele.
    const otherId = String(Date.now() + 1)
    const other = await payload.update({
      collection: 'transactions',
      id: found.id,
      data: { mercadopago: { ...found.mercadopago, paymentId: otherId } },
    })
    getPaid = async (id) => {
      if (id === paymentId) throw new Error('fetch failed')
      return {
        id,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: other.amount! / 100,
        currency_id: 'BRL',
        external_reference: other.mercadopago!.reference!,
        payment_method_id: 'pix',
      }
    }
    try {
      gotten = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect([...gotten].sort()).toEqual([paymentId, otherId].sort())
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(2) // só os dois Pix chegaram ao MP: o cartão não foi cobrado
      expect(txs.find((t) => t.id === other.id)!.status).toBe('succeeded')
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: other.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('2 Pix anteriores com QR mostrado → as leituras no MP começam juntas (a 2ª antes de a 1ª terminar) e a nova tentativa segue', async () => {
    const { cart, old, paymentId } = await recentPix({
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
    })
    const second = await initiateOn(cart, PIX) // 2º QR do mesmo carrinho
    // Dois QR pendentes ao mesmo tempo (dados de antes do cancelamento): o 2º cancelou o 1º.
    await payload.update({ collection: 'transactions', id: old.id, data: { status: 'pending' } })
    const other = second.txs.find((t) => t.id !== old.id)!
    expect(other.mercadopago?.paymentId).toBeTruthy()
    const byPayment = new Map([
      [paymentId, old],
      [other.mercadopago!.paymentId!, other],
    ])
    let finished = 0
    const finishedWhenStarted: number[] = []
    gotten = []
    events = []
    getPaid = async (id) => {
      finishedWhenStarted.push(finished)
      await new Promise((resolve) => setTimeout(resolve, 50))
      finished++
      const tx = byPayment.get(id)!
      return {
        id,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        transaction_amount: tx.amount! / 100,
        currency_id: 'BRL',
        external_reference: tx.mercadopago!.reference!,
        payment_method_id: 'pix',
      }
    }
    const { result, txs } = await initiateOn(cart, PIX)
    expect([...gotten].sort()).toEqual([...byPayment.keys()].sort())
    expect(finishedWhenStarted).toEqual([0, 0]) // nenhuma leitura terminou antes de a outra começar
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(result).not.toHaveProperty('error')
    // Os dois QR pendentes são cancelados antes do novo.
    expect(events.filter((e) => e.startsWith('cancel:')).sort()).toEqual(
      [...byPayment.keys()].map((id) => `cancel:${id}`).sort(),
    )
    expect(events.at(-1)).toMatch(/^create:/)
    expect(txs).toHaveLength(3)
  })

  test('cartão anterior em análise há mais de 2 min e a consulta ao MP falhou → 503, nada criado', async () => {
    const { cart, old } = await staleCard(new Error('fetch failed'))
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({
      error: true,
      status: 503,
      message: UNCONFIRMED,
    })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })
})

/** Consulta das tentativas do carrinho feita pelo initiatePayment (antes de cobrar). */
function attemptsQuery(args: { collection: string; where?: unknown }) {
  const where = JSON.stringify(args.where)
  return (
    args.collection === 'transactions' && where.includes('"cart"') && where.includes('"status"')
  )
}

/**
 * Cartão anterior cobrado (`pending` com `paymentId`, sem notícia do webhook) há
 * 3 min; o MP agora responde `mp` (ou falha) quando o pagamento é lido.
 */
const staleCard = (mp: Partial<PaymentResponse> | Error) => staleAttempt(CARD, 'master', mp)

/** Pix anterior com QR mostrado (`pending` com `paymentId`) há 3 min; idem. */
const stalePix = (mp: Partial<PaymentResponse> | Error) => staleAttempt(PIX, 'pix', mp)

/** Pix anterior com QR mostrado agora mesmo (menos de 2 min); idem. */
const recentPix = (mp: Partial<PaymentResponse> | Error) => staleAttempt(PIX, 'pix', mp, 0)

/**
 * Pix anterior criado agora mesmo sem código (a criação respondeu `in_process`, gravado na
 * tentativa), que o MP ainda lê como sendo gerado; P-1106.
 */
async function generatingPix() {
  const setup = await recentPix(GENERATING)
  await payload.update({
    collection: 'transactions',
    id: setup.old.id,
    data: {
      mercadopago: {
        ...setup.old.mercadopago,
        paymentId: setup.paymentId,
        statusDetail: 'in_process',
      },
    },
  })
  return setup
}

let staleSeq = 0

async function staleAttempt(
  paymentData: unknown,
  methodId: string,
  mp: Partial<PaymentResponse> | Error,
  minutesAgo = 3,
) {
  const first = await initiate(paymentData)
  const old = first.txs[0]!
  expect(old).toMatchObject({ status: 'pending', mercadopago: { paymentMethodId: methodId } })
  // id próprio, novo a cada chamada (o id do pagamento é único no banco, P-1123): é por ele
  // que o MP falso responde a leitura e o cancelamento desta tentativa.
  const paymentId = `${Date.now()}${++staleSeq}`
  await payload.update({
    collection: 'transactions',
    id: old.id,
    data: { mercadopago: { ...old.mercadopago, paymentId } },
  })
  if (minutesAgo) await age(old.id, minutesAgo)
  getPaid = async () => {
    if (mp instanceof Error) throw mp
    return {
      id: paymentId,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: methodId,
      ...mp,
    }
  }
  return { cart: first.cart, old, paymentId }
}

const SWITCH_FAILED =
  'Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes.'
/** Pix pendente no MP (QR mostrado e ainda não pago). */
const PIX_PENDING = { status: 'pending', status_detail: 'pending_waiting_transfer' }
/** Pagamento aprovado no MP (Pix pago ou cartão aprovado). */
const APPROVED = { status: 'approved', status_detail: 'accredited' }
/** Pix pendente no MP com a validade vencida há `ms` (o MP ainda não o fechou). */
const pixExpiredFor = (ms: number) => ({
  ...PIX_PENDING,
  date_of_expiration: new Date(Date.now() - ms).toISOString(),
})

describe('Pix antigo cancelado antes de qualquer pagamento novo do mesmo carrinho', () => {
  // `in_review` (sandbox, 11/12/2026): o Pix pago no instante do cancelamento fica em análise,
  // e pode virar pago. É espera: nada novo é cobrado (passo 1.5).
  const IN_REVIEW = { status: 'in_process', status_detail: 'in_review' }

  test('antigo em análise no MP (lido assim) → 409 "sendo confirmado" com a referência dele, nada cancelado nem cobrado', async () => {
    const { cart, old, paymentId } = await recentPix(IN_REVIEW)
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(events).toEqual([`get:${paymentId}`])
    expect(calls).toHaveLength(1) // só o Pix antigo chegou ao MP
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('o cancelamento responde em análise, mesmo com o Pix já vencido → 409 "sendo confirmado", nada cobrado', async () => {
    const { cart, old, paymentId } = await recentPix(pixExpiredFor(10 * 60_000))
    cancelPaid = async (id) => ({ ...(await getPaid(id)), ...IN_REVIEW })
    const error = vi.spyOn(payload.logger, 'error')
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix em análise no Mercado Pago depois do cancelamento: pode ser aprovado',
      transactionID: old.id,
    })
  })

  test.each([
    ['cartão', CARD],
    ['Pix ("Tentar de novo" ou outra aba)', PIX],
  ])(
    'Pix desta compra ainda sem código (sendo gerado no MP) e um pagamento novo por %s → 409 `pix_gerando` com a referência dele, nada cancelado nem cobrado (P-1106)',
    async (_, paymentData) => {
      const { cart, old, paymentId } = await generatingPix()
      const error = vi.spyOn(payload.logger, 'error')
      events = []
      const { result, txs } = await initiateOn(cart, paymentData)
      expect(result).toEqual(refusedGenerating(old.mercadopago!.reference!))
      expect(events).toEqual([`get:${paymentId}`])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
      // Sem alerta: nada está em análise nem ficou pagável por descuido.
      expect(error).not.toHaveBeenCalled()
    },
  )

  test('Pix sendo gerado e outro Pix do carrinho em análise no MP → 409 "sendo confirmado" (a análise pesa mais), nada cobrado', async () => {
    const { cart, old, paymentId } = await generatingPix()
    const generatingRead = getPaid
    // A 2ª tentativa do carrinho: Pix com QR mostrado, que o MP pôs em análise.
    const reviewing = await payload.create({
      collection: 'transactions',
      data: {
        customerEmail: 'cliente@exemplo.com.br',
        customer: buyer.id,
        amount: old.amount,
        currency: 'BRL',
        cart: cart.id,
        paymentMethod: 'mercadopago',
        status: 'pending',
        mercadopago: {
          reference: crypto.randomUUID(),
          paymentId: `${paymentId}r`,
          paymentMethodId: 'pix',
        },
      },
    })
    getPaid = async (id) =>
      id === paymentId
        ? generatingRead(id)
        : {
            id,
            transaction_amount: old.amount! / 100,
            currency_id: 'BRL',
            external_reference: reviewing.mercadopago!.reference!,
            payment_method_id: 'pix',
            ...IN_REVIEW,
          }
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(reviewing.mercadopago!.reference!))
    expect(events.filter((e) => !e.startsWith('get:'))).toEqual([])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.status)).toEqual(['pending', 'pending'])
  })

  test('Pix com o código já pronto depois de "sendo gerado" → o "Tentar de novo" cancela o antigo e cria um só (P-1106)', async () => {
    const { cart, old, paymentId } = await recentPix(PIX_PENDING)
    // A criação respondeu "sendo gerado" (gravado assim na tentativa); agora o código chegou.
    await payload.update({
      collection: 'transactions',
      id: old.id,
      data: { mercadopago: { ...old.mercadopago, paymentId, statusDetail: 'in_process' } },
    })
    events = []
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(events).toEqual([
      `get:${paymentId}`,
      `cancel:${paymentId}`,
      expect.stringMatching(/^create:/),
    ])
    expect(txs).toHaveLength(2)
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
    expect(txs.find((t) => t.id !== old.id)!.status).toBe('pending')
  })

  test.each([
    ['sem a referência (sendo gerado)', { ...GENERATING, external_reference: undefined }],
    ['com outra referência (sendo gerado)', { ...GENERATING, external_reference: 'outra' }],
    ['sem a referência (em análise)', { ...IN_REVIEW, external_reference: undefined }],
    ['sem a referência (pendente e válido)', { ...PIX_PENDING, external_reference: undefined }],
  ])(
    'a leitura do Pix anterior vem %s → 503 "estamos conferindo", nada cancelado nem criado (nunca 2 Pix pagáveis)',
    async (_, read) => {
      const { cart, old, paymentId } = await recentPix(read)
      events = []
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
      expect(events).toEqual([`get:${paymentId}`])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    },
  )

  test('antigo já pago (o MP recusa cancelar: pago entre a leitura e o cancelamento) → lido de novo, pedido criado, 409 "já comprado", nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix(PIX_PENDING)
    const readPending = getPaid
    cancelPaid = async () => {
      // O cliente pagou o QR agora mesmo: o MP não cancela pagamento aprovado.
      getPaid = async (id) => ({
        ...(await readPending(id)),
        status: 'approved',
        status_detail: 'accredited',
      })
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    try {
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('antigo pago e o webhook cria o pedido no meio do cancelamento (a leitura daqui acha a transação já liquidada) → 409 "já comprado", um pedido só, nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old } = await recentPix(PIX_PENDING)
    const readPending = getPaid
    cancelPaid = async (id) => {
      const approved = {
        ...(await readPending(id)),
        status: 'approved',
        status_detail: 'accredited',
      }
      getPaid = async () => approved
      // O webhook chega antes da nova leitura e fica com a transação.
      const settled = await settlePayment(
        await createLocalReq({}, payload),
        approved as PaymentResponse,
      )
      expect(settled).toBe('order-created')
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    try {
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1) // só o Pix chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(1)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test.each([
    ['valor diferente', () => PIX_PENDING, { transaction_amount: 1 }],
    ['moeda diferente', () => PIX_PENDING, { currency_id: 'USD' }],
    // Vencido que não cancelou deixaria a compra seguir: aprovado sem pedido, nunca.
    [
      'valor diferente, Pix já vencido',
      () => pixExpiredFor(10 * 60_000),
      { transaction_amount: 1 },
    ],
  ])(
    'antigo aprovado no MP no meio do cancelamento e sem pedido aqui (%s) → 503 "não conseguimos confirmar", nunca "já comprado": nada criado nem cobrado, o erro no log',
    async (_, pending, mismatch) => {
      const { cart, old, paymentId } = await recentPix(pending())
      const readPending = getPaid
      cancelPaid = async () => {
        // O MP diz aprovado, mas o `settlePayment` não o aplica: nenhum pedido nasce.
        getPaid = async (id) => ({
          ...(await readPending(id)),
          status: 'approved',
          status_detail: 'accredited',
          ...mismatch,
        })
        throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
      }
      const logError = vi.spyOn(payload.logger, 'error')
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(calls).toHaveLength(1) // só o Pix de antes chegou ao MP: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
      const orders = await payload.find({
        collection: 'orders',
        depth: 0,
        where: { transactions: { equals: old.id } },
      })
      expect(orders.totalDocs).toBe(0)
      expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Falha ao cancelar o Pix anterior no Mercado Pago',
          transactionID: old.id,
          errorName: 'Error',
        },
        {
          msg: 'Pagamento aprovado com valor diferente da transação: pedido não criado',
          paymentId,
          transactionID: old.id,
        },
      ])
    },
  )

  test.each([
    ['rede', new Error('fetch failed'), 'pendente'],
    ['erro do MP', Object.assign(new Error('internal_error'), { status: 500 }), 'pendente'],
    ['rede, e a nova leitura também falhou', new Error('fetch failed'), 'falhou'],
  ])(
    'cancelamento falhou (%s) → 503 pix_cancelamento e nada criado: o antigo continua pendente',
    async (_, error, reread) => {
      const { cart, old, paymentId } = await recentPix(PIX_PENDING)
      cancelPaid = async () => {
        if (reread === 'falhou') {
          getPaid = async () => {
            throw new Error('fetch failed')
          }
        }
        throw error
      }
      events = []
      const logError = vi.spyOn(payload.logger, 'error')
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({
        error: true,
        status: 503,
        code: 'pix_cancelamento',
        message: SWITCH_FAILED,
      })
      expect(logError.mock.calls.map(([entry]) => entry).at(-1)).toEqual({
        msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        transactionID: old.id,
      })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    },
  )

  test('MP respondeu ao cancelamento sem cancelar (continua pendente) → 503 pix_cancelamento, nada criado, e o alerta no log', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    const readPending = getPaid
    cancelPaid = (id) => readPending(id)
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, PIX)
    // O Pix segue pagável: o alerta, só com o id da tentativa (passo 3 do dono, 07/12/2026).
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        transactionID: old.id,
      },
    ])
    expect(result).toMatchObject({ error: true, status: 503, code: 'pix_cancelamento' })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  // silent-failure-hunter (07/12/2026): o banco que falha ao aplicar a leitura não cala o alerta.
  test('cancelamento falhou, o Pix segue pendente e o banco falha ao aplicar a leitura → o alerta sai mesmo assim', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    let cancelTried = false
    cancelPaid = async () => {
      cancelTried = true
      throw new Error('fetch failed')
    }
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (cancelTried && JSON.stringify(args.where ?? {}).includes('mercadopago.paymentId')) {
        throw databaseError('57P01')
      }
      return find(args)
    }) as typeof payload.find)
    const logError = vi.spyOn(payload.logger, 'error')
    await initiateOn(cart, CARD)
    expect(logError.mock.calls.map(([entry]) => entry)).toContainEqual({
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: old.id,
    })
  })

  test('frete recusado (preço mudou) não cancela o Pix: nem lido nem cancelado, 409 frete_mudou', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    events = []
    melhorEnvio = () => Response.json([meService(1), meService(2, '30.00')])
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_mudou' })
    expect(events).toEqual([])
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('Pix antigo vencido e ainda pendente no MP (ele só o fecha até 30 dias depois) → cancelado, o novo segue', async () => {
    const { cart, old, paymentId } = await recentPix(pixExpiredFor(10 * 60_000))
    events = []
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ status: 'pending' })
    expect(result).not.toHaveProperty('error')
    expect(events).toEqual([
      `get:${paymentId}`,
      `cancel:${paymentId}`,
      expect.stringMatching(/^create:/),
    ])
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
  })

  test.each([
    ['rede', new Error('fetch failed'), 'pendente'],
    ['rede, e a nova leitura também falhou', new TypeError('fetch failed'), 'falhou'],
    ['o MP respondeu sem cancelar', null, 'pendente'],
  ])(
    'Pix antigo vencido e o cancelamento falhou (%s) → sem 503: o novo segue e o log leva só ids, o nome e o código do erro',
    async (_, error, reread) => {
      const { cart, old, paymentId } = await recentPix(pixExpiredFor(10 * 60_000))
      const readPending = getPaid
      cancelPaid = async (id) => {
        if (reread === 'falhou') {
          getPaid = async () => {
            throw Object.assign(new RangeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } })
          }
        }
        if (error) throw error
        return readPending(id)
      }
      const logError = vi.spyOn(payload.logger, 'error')
      const logWarn = vi.spyOn(payload.logger, 'warn')
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ status: 'approved' })
      expect(result).not.toHaveProperty('error')
      expect(events).toEqual([
        `get:${paymentId}`,
        `cancel:${paymentId}`,
        ...(error ? [`get:${paymentId}`] : []),
        expect.stringMatching(/^create:/),
      ])
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
      // A falha do cancelamento e, se a nova leitura também falhou, a dela: sem ela no log,
      // ninguém saberia por que o Pix ficou aberto.
      expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
        ...(error
          ? [
              {
                msg: 'Falha ao cancelar o Pix anterior no Mercado Pago',
                transactionID: old.id,
                errorName: error.name,
              },
            ]
          : []),
        ...(reread === 'falhou'
          ? [
              {
                msg: 'Falha ao ler de novo o Pix anterior no Mercado Pago',
                transactionID: old.id,
                errorName: 'RangeError',
                code: 'ETIMEDOUT',
              },
            ]
          : []),
      ])
      expect(logWarn.mock.calls.map(([entry]) => entry)).toEqual([
        { msg: 'Pix anterior não cancelado no Mercado Pago', transactionID: old.id },
      ])
    },
  )

  test('Pix antigo vencido e pago mesmo assim (o MP recusa cancelar) → lido de novo, pedido criado, 409 "já comprado", nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentPix(pixExpiredFor(10 * 60_000))
    const readPending = getPaid
    cancelPaid = async () => {
      getPaid = async (id) => ({
        ...(await readPending(id)),
        status: 'approved',
        status_detail: 'accredited',
      })
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    try {
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test.each([
    ['vencido há 30 s (relógio do MP pode estar atrás do nosso)', () => pixExpiredFor(30_000)],
    ['validade ilegível', () => ({ ...PIX_PENDING, date_of_expiration: 'sem data' })],
  ])(
    'Pix antigo perto do vencimento (%s) vale a regra do válido: cancelamento falhou → 503 pix_cancelamento, nada criado',
    async (_, mp) => {
      const { cart, old, paymentId } = await recentPix(mp())
      cancelPaid = async () => {
        throw new Error('fetch failed')
      }
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({
        error: true,
        status: 503,
        code: 'pix_cancelamento',
        message: SWITCH_FAILED,
      })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    },
  )

  test('Pix antigo ainda dentro da validade → cancelado', async () => {
    const { cart, paymentId } = await recentPix({
      ...PIX_PENDING,
      date_of_expiration: new Date(Date.now() + 60_000).toISOString(),
    })
    events = []
    await initiateOn(cart, PIX)
    expect(events).toContain(`cancel:${paymentId}`)
  })

  test('pagamento do MP com outra referência (não é o Pix desta transação), pendente e válido → não é cancelado, log só com ids, 503 "estamos conferindo", nada criado', async () => {
    const { cart, old, paymentId } = await recentPix({
      ...PIX_PENDING,
      external_reference: crypto.randomUUID(),
    })
    const log = vi.spyOn(payload.logger, 'error')
    events = []
    const { result, txs } = await initiateOn(cart, PIX)
    // A leitura não confirma que o Pix desta tentativa fechou: ele pode estar pagável (P-1106).
    expect(events).toEqual([`get:${paymentId}`])
    expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    expect(log.mock.calls.map(([entry]) => entry)).toContainEqual({
      msg: 'Pix anterior não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: old.id,
      paymentId,
    })
  })

  test.each([
    ['vencido', () => ({ ...pixExpiredFor(10 * 60_000), external_reference: 'outra' })],
    [
      'cancelado',
      () => ({ status: 'cancelled', status_detail: 'by_collector', external_reference: 'outra' }),
    ],
  ])(
    'pagamento do MP com outra referência, %s (ninguém o paga mais) → não é cancelado, o novo segue',
    async (_, read) => {
      const { cart, old, paymentId } = await recentPix(read())
      events = []
      const { result, txs } = await initiateOn(cart, PIX)
      expect(events).toEqual([`get:${paymentId}`, expect.stringMatching(/^create:/)])
      expect(result).toMatchObject({ status: 'pending' })
      expect(result).not.toHaveProperty('error')
      expect(txs.find((t) => t.id === old.id)!.status).toBe('pending')
    },
  )

  test('outra aba mostrou um Pix depois da leitura das tentativas → 409 "em andamento" com a referência do Pix dela, nada criado (nunca dois Pix pagáveis)', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const find = payload.find.bind(payload)
    const otherReference = crypto.randomUUID()
    let other: { id: number } | undefined
    let created = false
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      const result = await find(args)
      // Logo depois de este pedido ler as tentativas, a outra aba cria o Pix dela e mostra o QR.
      if (attemptsQuery(args) && !created) {
        created = true
        other = await payload.create({
          collection: 'transactions',
          data: {
            customerEmail: 'cliente@exemplo.com.br',
            amount: 5000,
            currency: 'BRL',
            cart: cart.id,
            paymentMethod: 'mercadopago',
            status: 'pending',
            mercadopago: {
              reference: otherReference,
              paymentId: String(Date.now()),
              paymentMethodId: 'pix',
            },
          },
        })
      }
      return result
    }) as never)
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedInProgress(otherReference))
    expect(calls).toHaveLength(0)
    expect(txs.map((t) => t.id)).toEqual([other!.id])
  })

  // Decisão do dono (03/12/2026), "na dúvida, não cobra": o Pix aberto é cancelado mesmo
  // quando a tentativa nova acaba recusada por outra tentativa em curso do carrinho.
  test.each([
    [
      'outro Pix ainda sem resposta do MP → 409 "em andamento"',
      { status: 'pending', paymentMethodId: 'pix' },
      refusedInProgress,
    ],
    [
      'um cartão ainda sem resposta do MP → 409 "sendo confirmado"',
      { status: 'pending', paymentMethodId: 'master' },
      refusedConfirming,
    ],
    [
      'outra tentativa sendo liquidada pelo webhook → 409 "sendo confirmado"',
      { status: 'processing', paymentMethodId: 'pix' },
      refusedConfirming,
    ],
  ] as const)(
    'o carrinho tem %s com a referência dela, e o Pix à vista é cancelado no MP antes da recusa; nada criado',
    async (_, { status, paymentMethodId }, refusal) => {
      const { cart, old, paymentId } = await recentPix(PIX_PENDING)
      // Tentativa de outra aba, criada agora (há menos de 2 min).
      const other = await payload.create({
        collection: 'transactions',
        data: {
          customerEmail: 'cliente@exemplo.com.br',
          amount: 12350,
          currency: 'BRL',
          cart: cart.id,
          paymentMethod: 'mercadopago',
          status,
          mercadopago: { reference: crypto.randomUUID(), paymentMethodId },
        },
      })
      events = []
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toEqual(refusal(other.mercadopago!.reference!))
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`])
      expect(txs.map((t) => [t.id, t.status]).sort()).toEqual(
        [
          [old.id, 'cancelled'],
          [other.id, status],
        ].sort(),
      )
    },
  )

  test('transação gravada com a impressão digital do checkout (itens cobrados, frete, endereço e contato; sem o e-mail, P-1171)', async () => {
    const { txs } = await initiate(PIX)
    const { contact, delivery } = checkoutData()
    expect(txs[0]!.checkoutFingerprint).toBe(
      checkoutFingerprint({
        contact,
        delivery,
        shipping: { service: 'sedex', cents: 2350, minDays: 3, maxDays: 4 },
        items: [{ product: productID, quantity: 2, unitCents: 5000 }],
      }),
    )
  })
})

describe('carrinho comprado por um Pix: os outros Pix pendentes dele são cancelados "se der" antes do 409', () => {
  let inventory: number | null | undefined
  beforeEach(async () => {
    inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
  })
  // O pedido criado baixa o estoque do produto dos outros testes: devolve.
  afterEach(async () => {
    await payload.update({ collection: 'products', id: productID, data: { inventory } })
  })

  /**
   * Dois Pix com QR mostrado no mesmo carrinho (dados de antes do cancelamento): o MP diz
   * que o 2º foi pago (webhook perdido) e que o 1º está como `open`.
   */
  async function paidAndOpenPix(open: Partial<PaymentResponse> = PIX_PENDING) {
    const { cart, old, paymentId } = await recentPix(PIX_PENDING)
    const second = await initiateOn(cart, PIX) // 2º QR do mesmo carrinho: cancelou o 1º
    await payload.update({ collection: 'transactions', id: old.id, data: { status: 'pending' } })
    const found = second.txs.find((t) => t.id !== old.id)!
    // id próprio (o MP falso devolve sempre o mesmo): o settle acha a transação por ele.
    const paidId = String(Date.now() + 1)
    const paid = await payload.update({
      collection: 'transactions',
      id: found.id,
      data: { mercadopago: { ...found.mercadopago, paymentId: paidId } },
    })
    getPaid = async (id) => {
      const tx = id === paidId ? paid : old
      return {
        id,
        transaction_amount: tx.amount! / 100,
        currency_id: 'BRL',
        external_reference: tx.mercadopago!.reference!,
        payment_method_id: 'pix',
        ...(id === paidId ? { status: 'approved', status_detail: 'accredited' } : open),
      }
    }
    events = []
    return { cart, open: old, openId: paymentId, paid, paidId }
  }

  /** Estado depois da tentativa: sempre 409 "já comprado", o pago virou pedido, nada novo criado. */
  async function expectPurchased(
    { cart, open, openId, paid, paidId }: Awaited<ReturnType<typeof paidAndOpenPix>>,
    openStatus: string,
    afterReads: string[],
  ) {
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(events.slice(0, 2).sort()).toEqual([`get:${openId}`, `get:${paidId}`].sort())
    expect(events.slice(2)).toEqual(afterReads) // nenhum `create:`: o cartão não foi cobrado
    expect(txs.map((t) => [t.id, t.status]).sort()).toEqual(
      [
        [open.id, openStatus],
        [paid.id, 'succeeded'],
      ].sort(),
    )
  }

  test.each([
    ['ainda válido', () => PIX_PENDING],
    ['vencido', () => pixExpiredFor(10 * 60_000)],
  ])('o outro Pix (%s) é cancelado no MP e fecha cancelled', async (_, open) => {
    const setup = await paidAndOpenPix(open())
    await expectPurchased(setup, 'cancelled', [`cancel:${setup.openId}`])
  })

  test('cancelamento falhou (rede) → 409 igual, o outro Pix fica pending e o log leva só ids, o nome e o código do erro', async () => {
    const setup = await paidAndOpenPix()
    cancelPaid = async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
    }
    const logError = vi.spyOn(payload.logger, 'error')
    const logWarn = vi.spyOn(payload.logger, 'warn')
    await expectPurchased(setup, 'pending', [`cancel:${setup.openId}`, `get:${setup.openId}`])
    // O outro Pix do carrinho já comprado segue pagável (pagamento em dobro possível): o alerta.
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao cancelar o Pix anterior no Mercado Pago',
        transactionID: setup.open.id,
        errorName: 'TypeError',
        code: 'ECONNRESET',
      },
      {
        msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        transactionID: setup.open.id,
      },
    ])
    expect(logWarn.mock.calls.map(([entry]) => entry)).toEqual([])
  })

  test('gravar o cancelamento falhou (banco) → 409 igual, log só com ids, o nome e o código do erro', async () => {
    const setup = await paidAndOpenPix()
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if ((args.data as { status?: string }).status === 'cancelled') {
        throw databaseError('57P01')
      }
      return updateOne(args)
    })
    const logError = vi.spyOn(payload.logger, 'error')
    await expectPurchased(setup, 'pending', [`cancel:${setup.openId}`])
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Falha ao cancelar o outro Pix do carrinho já comprado',
        transactionID: setup.open.id,
        errorName: 'Error',
        code: '57P01',
      },
    ])
  })

  test('o pagamento do outro Pix aponta para outra referência → não é cancelado, 409 igual', async () => {
    const setup = await paidAndOpenPix({ ...PIX_PENDING, external_reference: crypto.randomUUID() })
    await expectPurchased(setup, 'pending', [])
  })

  test('o outro Pix também foi pago (o MP recusa cancelar) → 409 igual e ele vira pedido "pagamento em dobro" (regra da etapa 5)', async () => {
    const setup = await paidAndOpenPix()
    const readOpen = getPaid
    cancelPaid = async () => {
      getPaid = async (id) => ({
        ...(await readOpen(id)),
        status: 'approved',
        status_detail: 'accredited',
      })
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    const { cart, open, openId, paid } = setup
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(events.slice(2)).toEqual([`cancel:${openId}`, `get:${openId}`])
    // No log de erro: a recusa do MP e o alerta de cobrança dupla (pedido do dono, 07/12/2026);
    // o "já comprado" do 2º pedido não é falha.
    expect(logError.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Falha ao cancelar o Pix anterior no Mercado Pago',
      'Possível cobrança dupla: reembolsar',
    ])
    expect(txs.map((t) => t.status)).toEqual(['succeeded', 'succeeded'])
    const orders = await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { in: [open.id, paid.id] } },
    })
    expect(orders.docs.map((o) => o.stockIssue ?? null).sort()).toEqual(
      [null, 'pagamento em dobro — reembolsar'].sort(),
    )
  })

  test('o outro Pix foi aprovado no MP com outro valor (sem pedido aqui) → 409 igual (o carrinho foi comprado pelo 1º), sem 2º pedido, e o erro no log', async () => {
    const setup = await paidAndOpenPix()
    const readOpen = getPaid
    cancelPaid = async () => {
      getPaid = async (id) => ({
        ...(await readOpen(id)),
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 1,
      })
      throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
    }
    const logError = vi.spyOn(payload.logger, 'error')
    const logWarn = vi.spyOn(payload.logger, 'warn')
    await expectPurchased(setup, 'pending', [`cancel:${setup.openId}`, `get:${setup.openId}`])
    expect(logError.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Falha ao cancelar o Pix anterior no Mercado Pago',
      'Pagamento aprovado com valor diferente da transação: pedido não criado',
    ])
    // Não é um Pix que ficou aberto: o aviso de "não cancelado" não sai.
    expect(logWarn).not.toHaveBeenCalled()
    const orders = await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { equals: setup.open.id } },
    })
    expect(orders.totalDocs).toBe(0)
  })

  // A ordem: o pedido criado vale mais que o aprovado sem pedido (que já foi ao log).
  test('já na leitura, um Pix virou pedido e o outro está aprovado no MP com outro valor (sem pedido aqui) → 409 "já comprado", nunca 503, sem 2º pedido, e o erro no log', async () => {
    const setup = await paidAndOpenPix({ ...APPROVED, transaction_amount: 1 })
    const logError = vi.spyOn(payload.logger, 'error')
    await expectPurchased(setup, 'pending', [])
    expect(logError.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Pagamento aprovado com valor diferente da transação: pedido não criado',
        paymentId: setup.openId,
        transactionID: setup.open.id,
      },
    ])
    const orders = await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { equals: setup.open.id } },
    })
    expect(orders.totalDocs).toBe(0)
  })

  // Carrinho não comprado: o Pix pendente fica pagável (pago, ele vira o pedido do carrinho).
  test('um Pix aprovado no MP com outro valor (sem pedido aqui) e o outro ainda pendente → 503 "não conseguimos confirmar" sem cancelar o pendente, nada criado nem cobrado', async () => {
    const { cart, open, openId, paid, paidId } = await paidAndOpenPix()
    const read = getPaid
    getPaid = async (id) => ({
      ...(await read(id)),
      ...(id === paidId ? { transaction_amount: 1 } : {}),
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual({ error: true, status: 503, message: UNCONFIRMED })
    // Só as 2 leituras: nenhum `cancel:` nem `create:`.
    expect([...events].sort()).toEqual([`get:${openId}`, `get:${paidId}`].sort())
    expect(calls).toHaveLength(2) // os 2 Pix de antes: o cartão não foi cobrado
    expect(txs.map((t) => [t.id, t.status]).sort()).toEqual(
      [
        [open.id, 'pending'],
        [paid.id, 'pending'],
      ].sort(),
    )
    const orders = await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { in: [open.id, paid.id] } },
    })
    expect(orders.totalDocs).toBe(0)
  })

  // Nenhum Pix pago na leitura: o pagamento chega entre a leitura e o cancelamento.
  test.each([
    ['é cancelado no MP e fecha cancelled', false, 'cancelled'],
    ['não cancela (rede) → fica pending, com o alerta no log', true, 'pending'],
  ])(
    'um Pix é pago antes do cancelamento (o MP recusa cancelar) → o outro Pix aberto %s, e só então 409 "já comprado"',
    async (_, otherFails, otherStatus) => {
      const { cart, open, openId, paid, paidId } = await paidAndOpenPix()
      const txOf = (id: string) => (id === paidId ? paid : open)
      const pending = async (id: string) => ({
        id,
        transaction_amount: txOf(id).amount! / 100,
        currency_id: 'BRL',
        external_reference: txOf(id).mercadopago!.reference!,
        payment_method_id: 'pix',
        ...PIX_PENDING,
      })
      getPaid = pending
      const cancel = cancelPaid
      // O 1º Pix que o servidor tenta cancelar foi pago agora mesmo.
      let paidNow: string | undefined
      cancelPaid = async (id) => {
        if (paidNow) {
          if (otherFails) throw new TypeError('fetch failed')
          return cancel(id)
        }
        paidNow = id
        getPaid = async (read) => ({
          ...(await pending(read)),
          ...(read === id ? { status: 'approved', status_detail: 'accredited' } : {}),
        })
        throw Object.assign(new Error('Payment cannot be cancelled'), { status: 400 })
      }
      const logError = vi.spyOn(payload.logger, 'error')
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
      const otherId = paidNow === paidId ? openId : paidId
      // Depois das 2 leituras: o pago (cancelamento recusado, lido de novo) e então o outro.
      expect(events.slice(2)).toEqual([
        `cancel:${paidNow}`,
        `get:${paidNow}`,
        `cancel:${otherId}`,
        ...(otherFails ? [`get:${otherId}`] : []),
      ])
      expect(calls).toHaveLength(2) // os 2 Pix de antes: o cartão não foi cobrado
      expect(txs.map((t) => [t.id, t.status]).sort()).toEqual(
        [
          [txOf(paidNow!).id, 'succeeded'],
          [txOf(otherId).id, otherStatus],
        ].sort(),
      )
      const alerts = logError.mock.calls
        .map(([entry]) => entry)
        .filter(
          (entry) =>
            (entry as { msg?: string }).msg ===
            'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
        )
      expect(alerts).toEqual(
        otherFails
          ? [
              {
                msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
                transactionID: txOf(otherId).id,
              },
            ]
          : [],
      )
    },
  )
})

describe('entrada do checkout: contato, entrega, frete, Turnstile e CPF do titular', () => {
  const { contact, delivery } = checkoutData()
  const withContact = (patch: Record<string, unknown>) => ({
    ...PIX,
    contact: { ...contact, ...patch },
  })
  const withDelivery = (patch: Record<string, unknown>) => ({
    ...PIX,
    delivery: { ...delivery, ...patch },
  })
  const withShipping = (patch: Record<string, unknown>) => ({
    ...PIX,
    shipping: { service: 'sedex', seenCents: 2350, ...patch },
  })
  const withHolder = (holderCpf: unknown) => ({
    ...CARD,
    payment: { ...CARD.payment, holderCpf },
  })
  const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'
  const INVALID = 'Dados de pagamento inválidos.'
  const SHIPPING = 'Escolha uma opção de entrega.'
  const long = (n: number) => 'a'.repeat(n)

  async function expectRefused(data: unknown, message: string) {
    const { result, txs } = await initiate(data)
    expect(result).toEqual({ error: true, status: 400, message })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  }

  test.each([
    ['nome vazio', withContact({ name: '' }), 'Digite seu nome e sobrenome.'],
    ['nome sem sobrenome', withContact({ name: 'Maria' }), 'Digite seu nome e sobrenome.'],
    ['nome longo', withContact({ name: `Maria ${long(80)}` }), 'Use no máximo 80 caracteres.'],
    ['celular vazio', withContact({ phone: '' }), 'Informe o celular.'],
    [
      'celular sem DDD',
      withContact({ phone: '987654321' }),
      'Informe um celular com DDD (11 números).',
    ],
    ['CEP vazio', withDelivery({ postalCode: '' }), 'Informe o CEP.'],
    ['CEP curto', withDelivery({ postalCode: '0131010' }), 'Informe um CEP válido (8 números).'],
    ['rua vazia', withDelivery({ street: '  ' }), 'Digite a rua.'],
    ['rua longa', withDelivery({ street: long(81) }), 'Use no máximo 80 caracteres.'],
    ['número vazio', withDelivery({ number: '' }), 'Obrigatório.'],
    ['número longo', withDelivery({ number: long(11) }), 'Use no máximo 10 caracteres.'],
    ['complemento longo', withDelivery({ complement: long(81) }), 'Use no máximo 80 caracteres.'],
    ['bairro vazio', withDelivery({ district: '' }), 'Digite o bairro.'],
    ['cidade vazia', withDelivery({ city: '' }), 'Digite a cidade.'],
    ['UF vazia', withDelivery({ state: '' }), 'Selecione.'],
    ['UF minúscula', withDelivery({ state: 'sp' }), 'Selecione.'],
    ['UF fora da lista', withDelivery({ state: 'XX' }), 'Selecione.'],
    ['destinatário longo', withDelivery({ recipient: long(81) }), 'Use no máximo 80 caracteres.'],
    ['referência longa', withDelivery({ reference: long(81) }), 'Use no máximo 80 caracteres.'],
    ['serviço de frete desconhecido', withShipping({ service: 'motoboy' }), SHIPPING],
    ['sem serviço de frete', withShipping({ service: undefined }), SHIPPING],
    ['sem token do Turnstile', { ...PIX, turnstileToken: undefined }, ROBOT],
    ['token do Turnstile vazio', { ...PIX, turnstileToken: '' }, ROBOT],
    ['cartão sem CPF do titular', withHolder(undefined), 'Informe o CPF.'],
    ['CPF do titular vazio', withHolder(''), 'Informe o CPF.'],
    ['CPF do titular inválido', withHolder('11111111111'), 'Informe um CPF válido (11 números).'],
  ])('%s: 400 com a mensagem do campo, nada criado, MP não chamado', async (_, data, message) => {
    await expectRefused(data, message)
  })

  test.each([
    ['sem contato', { ...PIX, contact: undefined }],
    ['sem entrega', { ...PIX, delivery: undefined }],
    ['entrega sem a chave da rua', { ...PIX, delivery: { ...delivery, street: undefined } }],
    ['sem frete', { ...PIX, shipping: undefined }],
    ['frete sem valor visto', withShipping({ seenCents: undefined })],
    ['valor visto negativo', withShipping({ seenCents: -1 })],
    ['valor visto fracionado', withShipping({ seenCents: 23.5 })],
    ['valor visto em texto', withShipping({ seenCents: '2350' })],
    ['sem total dos produtos visto', { ...PIX, seenProductsCents: undefined }],
    ['total dos produtos visto negativo', { ...PIX, seenProductsCents: -1 }],
    ['total dos produtos visto fracionado', { ...PIX, seenProductsCents: 100.5 }],
    ['total dos produtos visto em texto', { ...PIX, seenProductsCents: '10000' }],
    ['token do Turnstile acima de 2048', { ...PIX, turnstileToken: long(2049) }],
    ['token do cartão acima de 200', { ...CARD, payment: { ...CARD.payment, token: long(201) } }],
    [
      'bandeira acima de 200',
      { ...CARD, payment: { ...CARD.payment, paymentMethodID: long(201) } },
    ],
  ])('%s: 400 "Dados de pagamento inválidos.", nada criado', async (_, data) => {
    await expectRefused(data, INVALID)
  })

  test.each([
    ['S/N aceito no número', withDelivery({ number: 'S/N' })],
    [
      'sem complemento, destinatário e referência',
      withDelivery({
        complement: undefined,
        recipient: undefined,
        reference: undefined,
      }),
    ],
    ['Pix sem CPF do titular (só o cartão pede)', PIX],
    ['identificação do aparelho com 200', { ...PIX, deviceId: long(200) }],
    ['token do Turnstile com 2048', { ...PIX, turnstileToken: long(2048) }],
    ['cartão com CPF do titular', withHolder(CPF)],
  ])('%s: pagamento criado', async (_, data) => {
    const { result, txs } = await initiate(data)
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(calls).toHaveLength(1)
  })

  test('Turnstile: token e IP do pedido vão ao siteverify com o segredo (o IP do proxy, não o forjado)', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    // O 1º item do x-forwarded-for vem do cliente (forjável); o último, do proxy (clientAddress).
    const { result } = await initiateOn(cart, PIX, { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })
    expect(result).not.toHaveProperty('error')
    expect(siteverified).toEqual([
      { secret: 'segredo-do-teste', response: TURNSTILE_TOKEN, remoteip: '203.0.113.7' },
    ])
  })

  test.each([
    ['token recusado pela Cloudflare', async () => Response.json({ success: false })],
    [
      'siteverify fora do ar',
      async (): Promise<Response> => {
        throw new TypeError('fetch failed')
      },
    ],
  ])('%s: 403 code turnstile, sem ler o carrinho nem chamar o MP', async (_, answer) => {
    siteverify = answer
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    const findByID = vi.spyOn(payload, 'findByID')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toEqual({ error: true, status: 403, message: ROBOT, code: 'turnstile' })
    expect(siteverified).toHaveLength(1)
    // cartCharge lê o carrinho no banco: não leu, e o cliente do MP nem foi montado.
    expect(findByID.mock.calls.map(([a]) => a.collection)).not.toContain('carts')
    expect(gatewayBuilt).toBe(0)
    expect(calls).toHaveLength(0)
    expect(txs).toHaveLength(0)
    // Turnstile recusado não chama o Melhor Envio (nem o ViaCEP).
    expect(quoted).toEqual([])
  })

  test('entrada inválida para antes do Turnstile (a conferência mais barata primeiro)', async () => {
    await expectRefused({ ...PIX, contact: undefined }, INVALID)
    expect(siteverified).toEqual([])
  })

  test('PaymentError com code e details: os dois chegam ao corpo da resposta', async () => {
    fail = new PaymentError('O frete mudou.', 409, {
      code: 'SHIPPING_CHANGED',
      details: { cents: 2500 },
    })
    const { result } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 409,
      message: 'O frete mudou.',
      code: 'SHIPPING_CHANGED',
      details: { cents: 2500 },
    })
  })

  test('PaymentError sem code: o corpo não ganha code nem details', async () => {
    fail = new PaymentError('Recusado.', 409)
    const { result } = await initiate(PIX)
    expect(result).toEqual({ error: true, status: 409, message: 'Recusado.' })
  })
})

describe('total dos produtos visto: o servidor só cobra o total que a tela mostrou', () => {
  const TOTAL_CHANGED = {
    error: true,
    status: 409,
    code: 'total_mudou',
    details: { cents: 11000 },
    message: 'O total dos produtos mudou para R$\u00a0110,00. Confira o novo total e confirme.',
  }
  /** O dono muda o preço no painel com o Pagamento aberto: 2 × R$ 55,00 em vez de 2 × R$ 50,00. */
  async function withNewPrice<T>(run: () => Promise<T>): Promise<T> {
    await payload.update({ collection: 'products', id: productID, data: { priceInBRL: 5500 } })
    try {
      return await run()
    } finally {
      await payload.update({
        collection: 'products',
        id: productID,
        data: { priceInBRL: PRICE_CENTS },
      })
    }
  }

  test('igual ao do banco → pagamento criado', async () => {
    const { result, txs } = await initiate({ ...PIX, seenProductsCents: 10000 })
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(calls).toHaveLength(1)
  })

  test.each([
    ['Pix', PIX],
    ['cartão', CARD],
  ])(
    'preço mudou no painel (%s) → 409 total_mudou com o total novo sem o desconto do Pix, nada criado, frete nem cotado',
    async (_, paymentData) => {
      const { result, txs } = await withNewPrice(() => initiate(paymentData))
      expect(result).toEqual(TOTAL_CHANGED)
      expect(txs).toHaveLength(0)
      expect(gatewayBuilt).toBe(0)
      expect(calls).toHaveLength(0)
      // Depois do Turnstile e do carrinho, antes do frete.
      expect(siteverified).toHaveLength(1)
      expect(quoted).toEqual([])
    },
  )

  test('carrinho mudou em outra aba (a tela mostrava 1 unidade) → 409 total_mudou, nada criado', async () => {
    const { result, txs } = await initiate({ ...PIX, seenProductsCents: 5000 })
    expect(result).toMatchObject({ status: 409, code: 'total_mudou', details: { cents: 10000 } })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('total mudou não cancela o Pix antigo: nem lido nem cancelado', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    events = []
    const { result, txs } = await withNewPrice(() => initiateOn(cart, CARD))
    expect(result).toEqual(TOTAL_CHANGED)
    expect(events).toEqual([])
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })
})

describe('frete recotado no pagamento: o servidor cobra produtos + frete', () => {
  const { contact, delivery } = checkoutData()
  const SEDEX = { service: 'sedex', cents: 2350, minDays: 3, maxDays: 4 }

  /** Nada criado: nem transação, nem cliente do MP, nem pagamento. */
  function expectNothingCreated(txs: unknown[]) {
    expect(txs).toHaveLength(0)
    expect(gatewayBuilt).toBe(0)
    expect(calls).toHaveLength(0)
  }

  test('transação gravada com delivery/shipping/contact; cotação com o CEP da entrega', async () => {
    const { result, txs } = await initiate(PIX)
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(txs[0]).toMatchObject({ delivery, shipping: SEDEX, contact, amount: 11850 })
    expect(quoted.some((url) => url === `${VIACEP}/ws/${delivery.postalCode}/json/`)).toBe(true)
  })

  test('CPF do comprador gravado em contact.cpf, só dígitos; no cartão de outra pessoa, não o do titular', async () => {
    const HOLDER_CPF = '52998224725'
    const card = await initiate({ ...CARD, payment: { ...CARD.payment, holderCpf: HOLDER_CPF } })
    expect(card.result).not.toHaveProperty('error')
    expect(card.txs[0]!.contact).toEqual({ ...contact, cpf: CPF })
    // Ao MP vai o CPF de quem paga (o titular); a loja guarda o de quem comprou.
    expect(calls[0]!.body.payer?.identification?.number).toBe(HOLDER_CPF)
    const pix = await initiate(PIX)
    expect(pix.txs[0]!.contact).toEqual({ ...contact, cpf: CPF })
  })

  test('cartão com PAC: produtos + PAC, em 3x, e o PAC gravado', async () => {
    const { result, txs } = await initiate({
      ...CARD,
      payment: { ...CARD.payment, installments: 3 },
      shipping: { service: 'pac', seenCents: 1827 },
    })
    expect(result).not.toHaveProperty('error')
    expect(calls[0]!.body).toMatchObject({ transaction_amount: 118.27, installments: 3 })
    expect(txs[0]).toMatchObject({
      amount: 11827,
      shipping: { service: 'pac', cents: 1827, minDays: 7, maxDays: 9 },
    })
  })

  test('preço mudou → 409 frete_mudou com o preço e o prazo da cotação nova, nada criado', async () => {
    melhorEnvio = () => Response.json([meService(1), meService(2, '25.00')])
    const { result, txs } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 409,
      code: 'frete_mudou',
      details: {
        cents: 2500,
        prazoMin: 3,
        prazoMax: 4,
        chegaAte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      message: 'O frete mudou para R$\u00a025,00. Confira o novo total e confirme.',
    })
    expectNothingCreated(txs)
  })

  test('serviço sumiu → 409 frete_indisponivel, nada criado', async () => {
    melhorEnvio = () => Response.json([meService(1)])
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ error: true, status: 409, code: 'frete_indisponivel' })
    expectNothingCreated(txs)
  })

  test('UF do ViaCEP diferente → 400 endereco_cep, nada criado', async () => {
    viaCep = () => Response.json({ cep: '01310-100', localidade: 'São Paulo', uf: 'RJ' })
    const { result, txs } = await initiate(PIX)
    expect(result).toEqual({
      error: true,
      status: 400,
      code: 'endereco_cep',
      message: 'A cidade e o estado não batem com o CEP. Confira.',
    })
    expectNothingCreated(txs)
  })

  test('ViaCEP fora → aceita o endereço digitado e cobra', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    viaCep = () => Response.json({}, { status: 500 })
    const { result, txs } = await initiate(PIX)
    expect(result).not.toHaveProperty('error')
    expect(txs[0]).toMatchObject({ amount: 11850, shipping: SEDEX })
  })

  test('Melhor Envio fora → 503 frete_fora, nada criado', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    melhorEnvio = () => Response.json({ message: 'x' }, { status: 500 })
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ error: true, status: 503, code: 'frete_fora' })
    expectNothingCreated(txs)
  })
})

describe('dados ao Mercado Pago: pagador, entrega, frete e aparelho (aprovação)', () => {
  /** CPF de outra pessoa (dona do cartão), válido e fictício. */
  const HOLDER_CPF = '52998224725'
  const { contact, delivery } = checkoutData()

  test('corpo do cartão leva o CPF do titular', async () => {
    await initiate({ ...CARD, payment: { ...CARD.payment, holderCpf: HOLDER_CPF } })
    expect(calls[0]!.body.payer?.identification).toEqual({ type: 'CPF', number: HOLDER_CPF })
  })

  test('Pix leva o CPF do comprador', async () => {
    await initiate({ ...PIX, payer: { cpf: HOLDER_CPF } })
    expect(calls[0]!.body.payer?.identification).toEqual({ type: 'CPF', number: HOLDER_CPF })
  })

  test.each([
    ['Maria da Silva', 'Maria', 'da Silva'],
    ['  José   Carlos  ', 'José', 'Carlos'],
  ])('nome "%s" → first %s, last %s', async (name, first, last) => {
    await initiate({ ...PIX, contact: { ...contact, name } })
    const { payer, additional_info } = calls[0]!.body
    expect(payer).toMatchObject({ first_name: first, last_name: last })
    expect(additional_info?.payer).toMatchObject({ first_name: first, last_name: last })
  })

  test('telefone, endereço do comprador e endereço de entrega vão em additional_info', async () => {
    await initiate(PIX)
    const { additional_info } = calls[0]!.body
    expect(additional_info?.payer).toEqual({
      first_name: 'Maria',
      last_name: 'da Silva',
      phone: { area_code: '11', number: '987654321' },
      address: { zip_code: '01310100', street_name: 'Avenida Paulista', street_number: '1000' },
    })
    // Complemento é texto livre: não vira andar/apartamento.
    expect(additional_info?.shipments).toEqual({
      receiver_address: {
        zip_code: delivery.postalCode,
        street_name: delivery.street,
        street_number: delivery.number,
        city_name: delivery.city,
        state_name: delivery.state,
      },
    })
  })

  test.each([
    [
      'deviceId do script de segurança → cabeçalho',
      { ...PIX, deviceId: 'aparelho-1' },
      'aparelho-1',
    ],
    ['sem deviceId → sem cabeçalho', PIX, undefined],
    ['deviceId com 500 caracteres → descartado', { ...PIX, deviceId: 'a'.repeat(500) }, undefined],
    ['deviceId com 201 caracteres → descartado', { ...PIX, deviceId: 'a'.repeat(201) }, undefined],
    ['deviceId em número → descartado', { ...PIX, deviceId: 123 }, undefined],
    // P-1709: o valor vira cabeçalho HTTP; quebra de linha faria a chamada ao MP falhar.
    [
      'deviceId com quebra de linha → descartado',
      { ...PIX, deviceId: 'a\r\nX-Outro: 1' },
      undefined,
    ],
    ['deviceId com espaço → descartado', { ...PIX, deviceId: 'a b' }, undefined],
    ['deviceId com acento → descartado', { ...PIX, deviceId: 'aparelho-ç' }, undefined],
    [
      'deviceId com caractere de controle → descartado',
      { ...PIX, deviceId: 'a\u0000b' },
      undefined,
    ],
    [
      'deviceId com pontuação visível → cabeçalho',
      { ...PIX, deviceId: 'armor.0a1B:2c/3d+4e=_~' },
      'armor.0a1B:2c/3d+4e=_~',
    ],
  ])(
    'deviceId vira o cabeçalho de sessão; ausente → sem cabeçalho: %s',
    async (_, data, header) => {
      // A identificação do aparelho nunca bloqueia o pagamento.
      const { result, txs } = await initiate(data)
      expect(result).not.toHaveProperty('error')
      expect(txs).toHaveLength(1)
      expect(calls).toHaveLength(1)
      expect(calls[0]!.meliSessionId).toBe(header)
    },
  )

  test.each([
    ['veio', { ...PIX, deviceId: 'aparelho-1' }, true],
    ['não veio', PIX, false],
    ['veio inválida e foi descartada', { ...PIX, deviceId: 'b'.repeat(201) }, false],
    // Vazia não vira cabeçalho (client.ts): o log não pode dizer que chegou.
    ['veio vazia', { ...PIX, deviceId: '' }, false],
  ])(
    'o log do pagamento criado diz se a identificação do aparelho chegou, nunca o valor: %s',
    async (_, data, sent) => {
      const logs = (['info', 'warn', 'error'] as const).map((level) =>
        vi.spyOn(payload.logger, level),
      )
      const { txs } = await initiate(data)
      const logged = logs.flatMap((log) => log.mock.calls)
      expect(logged.filter(([entry]) => JSON.stringify(entry).includes('deviceId'))).toEqual([
        [{ msg: 'Pagamento criado no Mercado Pago', transactionID: txs[0]!.id, deviceId: sent }],
      ])
      if ('deviceId' in data && data.deviceId) {
        expect(JSON.stringify(logged)).not.toContain(data.deviceId)
      }
    },
  )

  test.each([
    ['pix', PIX],
    ['card', CARD],
  ] as const)('transaction_amount = valor de chargeFor (com frete): %s', async (method, data) => {
    await initiate(data)
    const { body } = calls[0]!
    // 2 × R$ 50,00 + SEDEX R$ 23,50 (o frete visto das fixtures).
    expect(body.transaction_amount).toBe(chargeFor(method, 10000, 2350).amountCents / 100)
    // Frete uma vez só, como item; nenhum campo de frete que o MP somaria de novo.
    const freight = body.additional_info?.items?.filter((i) => i.id.startsWith('frete-'))
    expect(freight).toEqual([expect.objectContaining({ quantity: 1, unit_price: 23.5 })])
    expect(body).not.toHaveProperty('shipping_amount')
    if (method === 'card') {
      const sum = body.additional_info!.items!.reduce((t, i) => t + i.unit_price * i.quantity, 0)
      expect(sum).toBe(body.transaction_amount)
    }
  })
})

describe('chamada sem resposta: a marca fica no banco, na própria tentativa', () => {
  const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN
  afterEach(() => {
    if (savedToken === undefined) delete process.env.MERCADOPAGO_ACCESS_TOKEN
    else process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
  })

  /**
   * Faz as vezes de outra instância da loja (outro processo, ou o mesmo depois de
   * reiniciar): adaptador e gateway de verdade, criados do zero a cada chamada, sem
   * guardar nada entre uma e outra. Só a rede do Mercado Pago é falsa (o `fetch` global).
   * O que prova a marca é a linha da tentativa lida direto do banco, mais abaixo.
   */
  async function initiateOnFreshStore(cart: Cart, paymentData: unknown) {
    const store = mercadoPagoAdapter({ checkoutDeps })
    const req = await createLocalReq({ user: buyer }, payload)
    req.headers = new Headers()
    const units = (cart.items ?? []).reduce((sum, item) => sum + item.quantity, 0)
    req.data = withCheckout(paymentData, units * PRICE_CENTS) as Record<string, unknown>
    return store.initiatePayment({
      data: {
        cart: cart as never,
        currency: 'BRL',
        customerEmail: buyer.email,
        billingAddress: {} as never,
      },
      req,
      transactionsSlug: 'transactions',
    })
  }
  const attemptsOfCart = async (cart: Cart) =>
    (
      await payload.find({
        collection: 'transactions',
        depth: 0,
        sort: 'createdAt',
        where: { cart: { equals: cart.id } },
      })
    ).docs

  test('1ª chamada sem resposta e as seguintes recusadas (429): a tentativa fica pendente no banco; outra instância não cobra de novo e, achando a order aprovada, cria o pedido', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    /** Chamadas de criação (`POST /v1/orders`) que chegaram ao Mercado Pago falso. */
    const creations: string[] = []
    /** A order que o Mercado Pago falso mostra na busca e na leitura (nenhuma, no começo). */
    const shown: { order?: Record<string, unknown> } = {}
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const href = String(url)
      if (init?.method === 'POST' && href.endsWith('/v1/orders')) {
        creations.push(new Headers(init.headers).get('X-Idempotency-Key') ?? '')
        // A 1ª chamada dá erro do servidor (pode ter criado a order); as outras, 429.
        return creations.length === 1
          ? Response.json({ message: 'internal_error' }, { status: 500 })
          : Response.json({}, { status: 429, headers: { 'Retry-After': '0' } })
      }
      // Busca pela referência e leitura pelo id: a order que a 1ª chamada criou, aprovada.
      if (href.includes('/v1/orders?'))
        return Response.json({ data: shown.order ? [shown.order] : [] })
      if (shown.order && href.endsWith(`/v1/orders/${String(shown.order.id)}`)) {
        return Response.json(shown.order)
      }
      throw new Error(`chamada inesperada ao Mercado Pago falso: ${init?.method} ${href}`)
    })

    // Instância A: o Mercado Pago não deu resposta definitiva.
    const first = await initiateOnFreshStore(cart, CARD)
    // Cartão sem resposta definitiva: "sendo confirmado" (decisão do dono, 07/12/2026).
    expect(first).toMatchObject({ error: true, code: 'confirmando', message: CONFIRMING })
    expect(creations).toHaveLength(3)
    expect(new Set(creations).size).toBe(1) // as 3 chamadas com a mesma chave
    const [attempt] = await attemptsOfCart(cart)
    // A marca: a tentativa fica `pending`, sem id do pagamento, no banco. Não `failed`.
    expect(attempt).toMatchObject({ status: 'pending', mercadopago: { reference: creations[0] } })
    expect(attempt!.mercadopago?.paymentId ?? null).toBeNull()

    // Instância B, logo depois (reinício do servidor ou outra máquina): lê a tentativa do
    // banco e recusa, sem cobrar de novo.
    creations.length = 0
    expect(await initiateOnFreshStore(cart, CARD)).toMatchObject({
      error: true,
      status: 409,
      message: CONFIRMING,
      code: 'confirmando',
    })
    expect(creations).toEqual([])

    // Instância C, minutos depois: o Mercado Pago mostra a order que a 1ª chamada criou.
    // Id único: o banco de teste guarda transações de outras rodadas.
    const orderId = `ORDTST${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`
    shown.order = {
      id: orderId,
      external_reference: attempt!.mercadopago!.reference,
      total_amount: (attempt!.amount! / 100).toFixed(2),
      currency: 'BRL',
      status: 'processed',
      status_detail: 'accredited',
      transactions: {
        payments: [
          {
            status: 'processed',
            status_detail: 'accredited',
            payment_method: { id: 'master', type: 'credit_card', installments: 1 },
          },
        ],
      },
    }
    await age(attempt!.id, 3)
    expect(await initiateOnFreshStore(cart, CARD)).toMatchObject({
      error: true,
      status: 409,
      message: PURCHASED,
    })
    expect(creations).toEqual([]) // nenhuma cobrança nova
    const after = await attemptsOfCart(cart)
    expect(after.map((tx) => tx.status)).toEqual(['succeeded'])
    expect(after[0]!.mercadopago?.paymentId).toBe(orderId)
    expect(after[0]!.order).toBeTruthy()
  })
})

describe('a tentativa pendente é a marca de "em andamento" (D-0049)', () => {
  const newCart = () =>
    payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
  /** O anti-robô sem resposta até `release()`: o pedido para antes de tudo no Mercado Pago. */
  function holdTurnstile() {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    siteverify = async () => {
      await held
      return Response.json({ success: true })
    }
    return () => release()
  }

  test('a tentativa guarda o código do clique; o carrinho não guarda nada do pedido', async () => {
    const cart = await newCart()
    const click = crypto.randomUUID()
    const { result, txs } = await initiateOn(cart, { ...PIX, click })
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
    expect(txs[0]!.checkoutClick).toBe(click)
    const stored = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: cart.id } },
    })
    expect(Object.keys(stored!).filter((k) => /checkout|version/i.test(k))).toEqual([])
  })

  test('dois cliques ao mesmo tempo no mesmo carrinho: os dois passam o anti-robô; um cria a tentativa e paga, o outro recebe "em andamento" apontando para ela', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const first = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    const second = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(2))
    release()
    const results = await Promise.all([first, second])
    const txs = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { cart: { equals: cart.id } },
    })
    expect(txs.docs).toHaveLength(1)
    expect(calls).toHaveLength(1)
    const refused = results.map((r) => r.result).filter((r) => 'error' in r)
    expect(refused).toEqual([refusedInProgress(txs.docs[0]!.mercadopago!.reference!)])
  })

  test('prazo: passou de ATTEMPT_CUTOFF_MS desde a chegada do pedido (a tela pode ter desistido) → 503, nada criado nem cobrado', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ATTEMPT_CUTOFF_MS + 1_000)
    release()
    const { result, txs } = await running
    expect(result).toEqual({
      error: true,
      status: 503,
      message: 'Não foi possível iniciar o pagamento. Tente de novo.',
    })
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('prazo: conta da chegada marcada pelo envelope, não do início do initiate (corpo lento) → 503, nada criado nem cobrado', async () => {
    const cart = await newCart()
    beforeInitiate = (req) => markArrival(req, Date.now() - ATTEMPT_CUTOFF_MS - 1_000)
    try {
      const { result, txs } = await initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
      expect(result).toMatchObject({ error: true, status: 503 })
      expect(txs).toHaveLength(0)
      expect(calls).toHaveLength(0)
    } finally {
      beforeInitiate = undefined
    }
  })

  test('chegada marcada no futuro (relógio esquisito) não estica o prazo: vale a hora do initiate', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    beforeInitiate = (req) => markArrival(req, Date.now() + 60_000)
    let running
    try {
      running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
      await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    } finally {
      beforeInitiate = undefined
    }
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ATTEMPT_CUTOFF_MS + 1_000)
    release()
    const { result, txs } = await running
    expect(result).toMatchObject({ error: true, status: 503 })
    expect(txs).toHaveLength(0)
  })

  test('prazo ainda dentro (1 s antes do corte) → a tentativa é criada', async () => {
    const cart = await newCart()
    const release = holdTurnstile()
    const running = initiateOn(cart, { ...PIX, click: crypto.randomUUID() })
    await vi.waitFor(() => expect(siteverified).toHaveLength(1))
    const realNow = Date.now.bind(Date)
    const offset = ATTEMPT_CUTOFF_MS - 1_000
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    release()
    const { result, txs } = await running
    expect(result).not.toHaveProperty('error')
    expect(txs).toHaveLength(1)
  })

  test.each([
    ['fora do formato', 'abc'],
    ['ausente', undefined],
    ['número', 123],
    ['UUID com espaço', ` ${crypto.randomUUID()}`],
  ])('código do clique %s → 400 "Dados de pagamento inválidos.", nada criado', async (_, click) => {
    const cart = await newCart()
    const { result, txs } = await initiateOn(cart, { ...PIX, click })
    expect(result).toMatchObject({
      error: true,
      status: 400,
      message: 'Dados de pagamento inválidos.',
    })
    expect(txs).toHaveLength(0)
  })
})

/**
 * D-0049: pago o Pix, o carrinho inteiro vira comprado e o que entrou depois vai para um
 * carrinho novo da conta. Nunca se cobra de novo o que já foi pago: o carrinho comprado recusa a
 * tentativa nova ("já comprado"), e a do carrinho novo cobra só a sobra.
 */
describe('carrinho comprado com sobra: a tentativa nova vai no carrinho novo e cobra só a sobra', () => {
  const restoreInventory = async (inventory: number | null | undefined) =>
    payload.update({ collection: 'products', id: productID, data: { inventory } })
  /** Uma conta nova (a sobra só tem onde ficar num carrinho de conta). */
  const newCustomer = () =>
    payload.create({
      collection: 'users',
      data: {
        email: `sobra-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles: ['customer'],
      },
    })

  test('um Pix de 2 é pago com 3 no carrinho → o carrinho comprado recusa ("já comprado"); o carrinho novo da conta tem 1 e a tentativa nele cobra 1', async () => {
    const { inventory } = await payload.findByID({ collection: 'products', id: productID })
    // Estoque próprio: os testes de cima deixam o do produto em qualquer valor.
    await restoreInventory(10)
    try {
      const owner = await newCustomer()
      const cart = await payload.create({
        collection: 'carts',
        data: { customer: owner.id, items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
      })
      const first = await initiateOn(cart, PIX)
      // id próprio: o MP falso devolve sempre o mesmo, e a liquidação acha a tentativa por ele.
      const old = await payload.update({
        collection: 'transactions',
        id: first.txs[0]!.id,
        data: { mercadopago: { ...first.txs[0]!.mercadopago, paymentId: `sobra-${Date.now()}` } },
      })
      // O cliente pôs mais 1 depois do Pix; o Pix (de 2) é pago.
      await payload.update({
        collection: 'carts',
        id: cart.id,
        data: { items: [{ product: productID, quantity: 3 }] },
      })
      await settlePayment(await createLocalReq({}, payload), {
        id: old.mercadopago!.paymentId!,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: old.amount! / 100,
        currency_id: 'BRL',
        external_reference: old.mercadopago!.reference!,
        payment_method_id: 'pix',
      } as PaymentResponse)
      const bought = await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })
      expect(bought.purchasedAt).toBeTruthy()
      const again = await initiateOn(bought, PIX)
      expect(again.result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1)

      const found = await payload.find({
        collection: 'carts',
        depth: 0,
        where: { and: [{ customer: { equals: owner.id } }, { purchasedAt: { exists: false } }] },
      })
      expect(found.docs).toHaveLength(1)
      const left = found.docs[0]!
      expect(left.items?.map((i) => i.quantity)).toEqual([1])
      const { result, txs } = await initiateOn(left, PIX)
      expect(result).not.toHaveProperty('error')
      expect(txs).toHaveLength(1)
      expect(txs[0]!.items?.map((i) => i.quantity)).toEqual([1])
    } finally {
      await restoreInventory(inventory)
    }
  })

  test('o Pix anterior vira pedido durante o pagamento novo → 409 "já comprado"; nada cobrado de novo', async () => {
    const { inventory } = await payload.findByID({ collection: 'products', id: productID })
    // Estoque próprio: os testes de cima deixam o do produto em qualquer valor.
    await restoreInventory(10)
    try {
      const { cart, old } = await stalePix(APPROVED)
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => t.id)).toEqual([old.id])
    } finally {
      await restoreInventory(inventory)
    }
  })

  test('o carrinho muda entre a leitura e a criação da tentativa (outra aba) → 409 "total mudou"; nada criado nem cobrado', async () => {
    const { cart, old } = await stalePix(PIX_PENDING)
    cancelPaid = async (id) => {
      // No meio do pagamento novo: o carrinho perde 1 (a cliente mudou em outra aba).
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: cart.id } },
        data: {
          items: (cart.items ?? []).map((i) => ({
            id: i.id,
            product: productID,
            quantity: i.quantity - 1,
          })),
        },
      })
      return {
        id,
        status: 'cancelled',
        status_detail: 'by_collector',
        external_reference: old.mercadopago!.reference!,
      }
    }
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({
      error: true,
      status: 409,
      code: 'total_mudou',
      details: { cents: PRICE_CENTS },
    })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => t.id)).toEqual([old.id])
  })
})

describe('Pix criado sem código (P-1106)', () => {
  test('a resposta diz "sendo gerado", sem QR, com a referência e o prazo deste Pix; o log diz "Pix criado sem código" só com o id', async () => {
    createdPix = { ...GENERATING, point_of_interaction: undefined }
    const info = vi.spyOn(payload.logger, 'info')
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({
      status: 'in_process',
      reference: txs[0]!.mercadopago!.reference,
      pixGerando: true,
      days: expect.objectContaining({ prazoMin: expect.any(Number), prazoMax: expect.any(Number) }),
    })
    expect(result).not.toHaveProperty('pix')
    expect(result).not.toHaveProperty('error')
    expect(txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { statusDetail: 'in_process', paymentMethodId: 'pix' },
    })
    expect(info).toHaveBeenCalledWith({ msg: 'Pix criado sem código', transactionID: txs[0]!.id })
  })

  test('Pix com o código na criação: nada de "sendo gerado"', async () => {
    const { result } = await initiate(PIX)
    expect(result).not.toHaveProperty('pixGerando')
  })

  test('cartão em processamento: nunca "sendo gerado"', async () => {
    createdCard = { ...GENERATING }
    const { result } = await initiate(CARD)
    expect(result).not.toHaveProperty('pixGerando')
  })
})

describe('o Pix desta tentativa foi pago durante a própria criação (item 1.9)', () => {
  test('o carrinho foi comprado por ESTA tentativa: aprovado (a tela vai à Confirmação), nunca "já comprado", nada cancelado', async () => {
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      // O aviso do MP liquida a própria tentativa antes de a criação voltar.
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: docs[0]!.id } },
        data: { status: 'succeeded' },
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: docs[0]!.cart as number } },
        data: { purchasedAt: new Date().toISOString() },
      })
    }
    const { result, txs } = await initiate(PIX)
    expect(result).toMatchObject({ status: 'approved', reference: txs[0]!.mercadopago!.reference })
    expect(result).not.toHaveProperty('error')
    expect(result).not.toHaveProperty('pix')
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })
})

describe('carrinho comprado durante a criação do Pix (P-1155)', () => {
  beforeEach(async () => {
    kick.mockClear()
    await clearPaymentJobs(payload)
  })

  /** Outra tentativa do carrinho é paga enquanto o MP cria este Pix. */
  function purchasedDuringCreate() {
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      await payload.db.updateOne({
        collection: 'carts',
        where: { id: { equals: docs[0]!.cart as number } },
        data: { purchasedAt: new Date().toISOString() },
      })
    }
  }

  test('o Pix novo é cancelado no MP, a tentativa fecha e a resposta é 409 "já comprado", sem QR', async () => {
    purchasedDuringCreate()
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    const paymentId = txs[0]!.mercadopago!.paymentId!
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([`cancel:${paymentId}`])
    expect(txs[0]!.status).toBe('cancelled')
    expect(await queuedOtherPix(payload)).toEqual([])
    expect(kick).not.toHaveBeenCalled()
  })

  test('o Pix novo veio sem código (sendo gerado): nada de cancelar nem de alerta falso; 409 "já comprado" e o cancelamento vai para a fila (P-1106)', async () => {
    purchasedDuringCreate()
    createdPix = { ...GENERATING, point_of_interaction: undefined }
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    // A API só cancela a order `created`/`action_required`: nem tenta.
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
    expect(txs[0]!.status).toBe('pending')
    expect(error).not.toHaveBeenCalled()
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test('o cancelamento falha: 409 "já comprado" mesmo assim (o QR nunca é mostrado) e o alerta vai ao log', async () => {
    purchasedDuringCreate()
    cancelPaid = async () => {
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    getPaid = async () => {
      throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })
    }
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(txs[0]!.status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)',
      transactionID: txs[0]!.id,
    })
    // A fila tenta de novo: o carrinho e este Pix, adiantada depois da resposta.
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
    expect(kick).toHaveBeenCalledTimes(1)
    // Com o MP de volta, a tarefa acha este Pix (id gravado) e o cancela.
    const tx = txs[0]!
    getPaid = async (id) => ({
      id,
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'pix',
    })
    cancelPaid = async (id) => ({
      ...(await getPaid(id)),
      status: 'cancelled',
      status_detail: 'by_collector',
    })
    await runOtherPixJobs(payload, fakeGateway)
    expect(
      (await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })).status,
    ).toBe('cancelled')
  })

  test('o banco falha ao aplicar o cancelamento: 409 "já comprado" mesmo assim e o erro vai ao log', async () => {
    purchasedDuringCreate()
    const updateOne = payload.db.updateOne.bind(payload.db)
    vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if (args.collection === 'transactions' && args.data.status === 'cancelled') {
        throw databaseError('08006')
      }
      return updateOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toEqual({ error: true, status: 409, message: PURCHASED })
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao cancelar o Pix de um carrinho já comprado',
        transactionID: txs[0]!.id,
      }),
    )
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: txs[0]!.cart as number, paid: txs[0]!.id },
    ])
  })

  test('a releitura do carrinho falha: o QR vai para a tela, como antes, e o erro vai ao log', async () => {
    const findOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementation(async (args) => {
      if (args.collection === 'carts' && events.some((e) => e.startsWith('create:'))) {
        throw databaseError('08006')
      }
      return findOne(args)
    })
    const error = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ pix: { qrCode: 'copia-e-cola' } })
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Falha ao reler o carrinho depois de criar o Pix',
        transactionID: txs[0]!.id,
      }),
    )
  })

  test('carrinho ainda aberto depois da criação: o QR vai para a tela, nada é cancelado', async () => {
    const { result } = await initiate({ payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ pix: { qrCode: 'copia-e-cola' } })
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })

  test('cartão: não se cancela (a cobrança em dobro é tratada na liquidação, que marca o pedido)', async () => {
    purchasedDuringCreate()
    const { result } = await initiate(CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })
})

/**
 * O teto de recusas do cartão (decisão 4 da parte 6): a 3ª recusa numa hora na conta (a 10ª no
 * IP) pausa o cartão por 1 h (só Pix). A recusa conta só o que o MP recusou: a order `rejected`,
 * o 402 que o gateway não conseguiu ler e a recusa tardia (o desafio do 3DS, a análise ou a
 * contingência que o MP recusa depois). Cada cartão reserva a recusa antes de ir ao MP.
 */
describe('teto de recusas do cartão', () => {
  let n = 0
  /** Um IP de documentação novo a cada chamada no arquivo. */
  const freshIp = () => ({ 'x-forwarded-for': `203.0.113.${++n}` })
  const REJECTED = { ...CARD, payment: { ...CARD.payment, token: 'tok_rejected' } }
  const PAUSED = { error: true, status: 429, code: 'cartao_pausado', message: CARD_PAUSED }

  /** Um "Pagar" num carrinho novo da compradora, deste IP. */
  async function payFrom(headers: Record<string, string>, paymentData: unknown) {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    return initiateOn(cart, paymentData, headers)
  }

  beforeEach(() => {
    // Os limites ligados (o setup dos testes os desliga).
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    resetRateLimiters()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    resetRateLimiters()
    // A compradora é a mesma em todos os testes: os contadores da conta dela saem.
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'card%' or key like 'paymentAccount:%' or key like 'ownerAlarm:%'`,
    )
  })

  test('as 2 primeiras recusas seguem como antes; a 3ª avisa da pausa; a 4ª nem chega ao Turnstile nem ao MP', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) {
      const { result } = await payFrom(ip, REJECTED)
      expect(result).toMatchObject({ status: 'rejected', recusa: 'banco' })
      expect(result).not.toHaveProperty('cartaoPausado')
    }
    const third = await payFrom(ip, REJECTED)
    expect(third.result).toMatchObject({
      status: 'rejected',
      recusa: 'banco',
      cartaoPausado: true,
    })
    expect(third.txs[0]?.status).toBe('failed')

    const fourth = await payFrom(ip, CARD)
    expect(fourth.result).toEqual(PAUSED)
    expect(fourth.txs).toHaveLength(0)
    expect(calls).toHaveLength(3)
    expect(siteverified).toHaveLength(3)
    expect(gatewayBuilt).toBe(3)
  })

  test('pausado, o Pix segue liberado', async () => {
    const ip = freshIp()
    for (let i = 0; i < 3; i++) await payFrom(ip, REJECTED)
    const { result, txs } = await payFrom(ip, { payment: { method: 'pix' }, payer: { cpf: CPF } })
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(txs).toHaveLength(1)
  })

  test('conta pela conta: a compradora pausada continua pausada em outro IP', async () => {
    for (let i = 0; i < 3; i++) await payFrom(freshIp(), REJECTED)
    expect((await payFrom(freshIp(), CARD)).result).toEqual(PAUSED)
  })

  test('cartão aprovado, cancelado na resposta e Pix não contam como recusa', async () => {
    const ip = freshIp()
    await payFrom(ip, REJECTED)
    await payFrom(ip, REJECTED)
    await payFrom(ip, CARD)
    await payFrom(ip, { ...CARD, payment: { ...CARD.payment, token: 'tok_cancelled' } })
    await payFrom(ip, { payment: { method: 'pix' }, payer: { cpf: CPF } })
    const { result } = await payFrom(ip, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(calls).toHaveLength(6)
  })

  test('402 que o gateway não leu é recusa: a 3ª já responde a pausa, e a 4ª não chega ao MP', async () => {
    const ip = freshIp()
    fail = Object.assign(new Error('recusado'), { status: 402 })
    for (let i = 0; i < 2; i++) {
      const { result } = await payFrom(ip, CARD)
      expect(result).toMatchObject({
        error: true,
        message: 'Não foi possível iniciar o pagamento. Tente de novo.',
      })
    }
    const third = await payFrom(ip, CARD)
    expect(third.result).toEqual(PAUSED)
    expect(third.txs[0]?.status).toBe('failed')
    fail = null
    expect((await payFrom(ip, CARD)).result).toEqual(PAUSED)
    expect(calls).toHaveLength(3)
  })

  test.each([
    ['400 (pedido inválido)', { status: 400 }],
    ['sem resposta (status 0)', { status: 0 }],
  ])('outra falha do MP (%s) não é recusa do cartão: não conta', async (_name, extra) => {
    const ip = freshIp()
    fail = Object.assign(new Error('falhou'), extra)
    for (let i = 0; i < 3; i++) await payFrom(ip, CARD)
    fail = null
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('2 cartões ao mesmo tempo depois de 2 recusas: só 1 chega ao MP; o outro espera ("em andamento"), sem pausar', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    calls = []
    // O 1º fica no MP falso até o 2º terminar: os 2 estão em curso ao mesmo tempo.
    let releaseFirst = () => {}
    duringCreate = () => new Promise<void>((resolve) => (releaseFirst = resolve))
    const first = payFrom(ip, REJECTED)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const b = await payFrom(ip, REJECTED)
    releaseFirst()
    const a = await first
    expect(calls).toHaveLength(1)
    const results = [a.result, b.result]
    expect(results).toContainEqual({
      error: true,
      status: 409,
      code: 'em_andamento',
      message:
        'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.',
    })
    // O que chegou ao MP foi a 3ª recusa: pausa.
    expect(results).toContainEqual(expect.objectContaining({ cartaoPausado: true }))
  })

  test('cartão aprovado devolve a reserva: depois de 2 recusas, aprovados seguidos nunca pausam', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    for (let i = 0; i < 3; i++) {
      expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
    }
    expect((await payFrom(ip, REJECTED)).result).toMatchObject({ cartaoPausado: true })
  })

  test('erro depois da reserva e antes do MP (prazo da tentativa vencido) também devolve a reserva', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    calls = []
    beforeInitiate = (req) => markArrival(req, Date.now() - ATTEMPT_CUTOFF_MS - 1_000)
    try {
      for (let i = 0; i < 3; i++) {
        expect((await payFrom(ip, CARD)).result).toMatchObject({ error: true, status: 503 })
      }
    } finally {
      beforeInitiate = undefined
    }
    expect(calls).toHaveLength(0)
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('recusa no desafio do 3DS, lida depois: conta 1 vez na conta da tentativa, e a 3ª pausa', async () => {
    const ip = freshIp()
    await payFrom(ip, REJECTED)
    const challenge = { ...CARD, payment: { ...CARD.payment, token: 'tok_challenge' } }
    const { txs } = await payFrom(ip, challenge)
    const tx = txs[0]!
    const refused = {
      id: tx.mercadopago!.paymentId!,
      status: 'rejected',
      status_detail: 'cc_rejected_3ds_challenge',
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'master',
    }
    const req = await createLocalReq({}, payload)
    expect(await settlePayment(req, refused as PaymentResponse)).toBe('failed')
    // O aviso repetido (o MP reenvia) não conta de novo: a tentativa já está fechada.
    expect(await settlePayment(req, refused as PaymentResponse)).toBe('already-settled')
    // 2 recusas (contada 2 vezes, seriam 3 e pausaria): o cartão segue.
    expect((await payFrom(freshIp(), CARD)).result).toMatchObject({ status: 'approved' })
    // A 3ª recusa pausa: a do desafio contou.
    expect((await payFrom(freshIp(), REJECTED)).result).toMatchObject({ cartaoPausado: true })
  })

  test('recusa do desafio lida antes de o pagamento gravar a resposta da criação: o pagamento não esperava o desafio, e ela não conta de novo', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    const req = await createLocalReq({}, payload)
    // O aviso do MP chega durante a criação, com a tentativa ainda sem a resposta gravada.
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      const tx = docs[0]!
      const refused = {
        id: `${RUN}corrida`,
        status: 'rejected',
        status_detail: 'cc_rejected_3ds_challenge',
        transaction_amount: tx.amount! / 100,
        currency_id: 'BRL',
        external_reference: reference,
        payment_method_id: 'master',
      }
      expect(await settlePayment(req, refused as PaymentResponse)).toBe('failed')
    }
    await payFrom(ip, { ...CARD, payment: { ...CARD.payment, token: 'tok_challenge' } })
    duringCreate = null
    // A tentativa foi fechada pelo aviso, sem contar: 2 recusas, o cartão segue.
    expect((await payFrom(freshIp(), CARD)).result).toMatchObject({ status: 'approved' })
  })

  /** A leitura do MP do pagamento da tentativa, `rejected` com o detalhe dado (ou outro status). */
  const lateRead = (
    tx: Transaction,
    status_detail: string,
    status = 'rejected',
    method = 'master',
  ) =>
    ({
      id: tx.mercadopago!.paymentId!,
      status,
      status_detail,
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: method,
    }) as PaymentResponse

  // P-1187 estendida: o cartão que a criação deixou em processamento (contingência, análise
  // manual) e o MP recusa depois é recusa do cartão como a do desafio; antes não contava.
  test('cartão em processamento recusado depois: cada recusa conta 1 vez na conta, e depois de 3 o cartão pausa (429)', async () => {
    const tokens = ['tok_in_review', 'tok_contingency', 'tok_in_review']
    for (const token of tokens) {
      const { result, txs } = await payFrom(freshIp(), {
        ...CARD,
        payment: { ...CARD.payment, token },
      })
      expect(result).toMatchObject({ status: 'in_process' })
      expect(result).not.toHaveProperty('recusa')
      const refused = lateRead(txs[0]!, 'cc_rejected_high_risk')
      const req = await createLocalReq({}, payload)
      expect(await settlePayment(req, refused)).toBe('failed')
      // O aviso repetido (o MP reenvia, o estado e a conferência releem) não conta de novo.
      expect(await settlePayment(req, refused)).toBe('already-settled')
    }
    expect((await payFrom(freshIp(), CARD)).result).toEqual(PAUSED)
  })

  test('cartão em processamento recusado depois: 2 assim e o cartão segue; a 3ª recusa (na hora) pausa', async () => {
    for (let i = 0; i < 2; i++) {
      const { txs } = await payFrom(freshIp(), {
        ...CARD,
        payment: { ...CARD.payment, token: 'tok_contingency' },
      })
      const req = await createLocalReq({}, payload)
      expect(await settlePayment(req, lateRead(txs[0]!, 'cc_rejected_other_reason'))).toBe('failed')
    }
    expect((await payFrom(freshIp(), CARD)).result).toMatchObject({ status: 'approved' })
    expect((await payFrom(freshIp(), REJECTED)).result).toMatchObject({ cartaoPausado: true })
  })

  test('o cartão em processamento que vence (tempo esgotado) ou é cancelado depois não conta', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    const later: [string, string][] = [
      ['expired', 'rejected'],
      ['by_collector', 'cancelled'],
    ]
    for (const [detail, status] of later) {
      const { txs } = await payFrom(ip, {
        ...CARD,
        payment: { ...CARD.payment, token: 'tok_in_review' },
      })
      await settlePayment(await createLocalReq({}, payload), lateRead(txs[0]!, detail, status))
    }
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('Pix recusado depois pelo MP não conta', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    for (let i = 0; i < 2; i++) {
      const { txs } = await payFrom(ip, { payment: { method: 'pix' }, payer: { cpf: CPF } })
      const refused = lateRead(txs[0]!, 'cc_rejected_other_reason', 'rejected', 'pix')
      expect(await settlePayment(await createLocalReq({}, payload), refused)).toBe('failed')
    }
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('recusa lida antes de o pagamento gravar a resposta da criação, que também foi recusa: conta 1 vez só (a do pagamento)', async () => {
    const ip = freshIp()
    await payFrom(ip, REJECTED)
    const req = await createLocalReq({}, payload)
    duringCreate = async (reference) => {
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        where: { 'mercadopago.reference': { equals: reference } },
      })
      const tx = docs[0]!
      const refused = {
        id: `${RUN}corrida-recusa`,
        status: 'rejected',
        status_detail: 'cc_rejected_other_reason',
        transaction_amount: tx.amount! / 100,
        currency_id: 'BRL',
        external_reference: reference,
        payment_method_id: 'master',
      }
      expect(await settlePayment(req, refused as PaymentResponse)).toBe('failed')
    }
    const { result } = await payFrom(ip, REJECTED)
    duringCreate = null
    expect(result).toMatchObject({ status: 'rejected' })
    expect(result).not.toHaveProperty('cartaoPausado')
    // 2 recusas (contada 2 vezes, seriam 3 e o cartão pausaria): o cartão segue.
    expect((await payFrom(freshIp(), CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('o desafio do 3DS que vence sem resposta não é recusa do banco: não conta', async () => {
    const ip = freshIp()
    for (let i = 0; i < 2; i++) await payFrom(ip, REJECTED)
    const challenge = { ...CARD, payment: { ...CARD.payment, token: 'tok_challenge' } }
    const { txs } = await payFrom(ip, challenge)
    const tx = txs[0]!
    const expired = {
      id: tx.mercadopago!.paymentId!,
      status: 'rejected',
      status_detail: '3ds_challenge_expired',
      transaction_amount: tx.amount! / 100,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
      payment_method_id: 'master',
    }
    expect(await settlePayment(await createLocalReq({}, payload), expired as PaymentResponse)).toBe(
      'failed',
    )
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })

  test('o pagamento também tem limite por conta: o 11º em 10 min, de qualquer IP, recebe 429', async () => {
    for (let i = 0; i < 10; i++) await payFrom(freshIp(), PIX)
    const { result, txs } = await payFrom(freshIp(), PIX)
    expect(result).toEqual({
      error: true,
      status: 429,
      message: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.',
    })
    expect(txs).toHaveLength(0)
  })

  // P-1195 (item 4.9 da auditoria): como o limite por IP (o envelope), o da conta manda o
  // `Retry-After` (segundos até a janela liberar) e nada de cache.
  test('o 429 do limite por conta manda o Retry-After, como o do IP', async () => {
    for (let i = 0; i < 10; i++) await payFrom(freshIp(), PIX)
    let seen: PayloadRequest | undefined
    beforeInitiate = (req) => (seen = req)
    try {
      const { result } = await payFrom(freshIp(), PIX)
      expect(result).toMatchObject({ error: true, status: 429 })
    } finally {
      beforeInitiate = undefined
    }
    const retryAfter = Number(seen?.responseHeaders?.get('Retry-After'))
    expect(Number.isInteger(retryAfter)).toBe(true)
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(10 * 60)
    expect(seen?.responseHeaders?.get('Cache-Control')).toBe('no-store')
  })

  test('dentro do limite por conta: nenhum Retry-After', async () => {
    let seen: PayloadRequest | undefined
    beforeInitiate = (req) => (seen = req)
    try {
      await payFrom(freshIp(), PIX)
    } finally {
      beforeInitiate = undefined
    }
    expect(seen?.responseHeaders?.get('Retry-After') ?? null).toBeNull()
  })

  test('recusa no Pix (MP rejeitou o Pix) não conta', async () => {
    const ip = freshIp()
    fail = Object.assign(new Error('recusado'), { status: 402 })
    for (let i = 0; i < 3; i++)
      await payFrom(ip, { payment: { method: 'pix' }, payer: { cpf: CPF } })
    fail = null
    expect((await payFrom(ip, CARD)).result).toMatchObject({ status: 'approved' })
  })
})

describe('desafio do 3DS (D-0039)', () => {
  const CARD_CHALLENGE = {
    payment: { method: 'card', token: 'tok_challenge', paymentMethodID: 'master', installments: 1 },
    payer: { cpf: CPF },
  }
  /** Cartão com o desafio aberto agora (`pending_challenge`, < 2 min); a leitura no MP é `mp`. */
  const recentChallenge = (mp: Partial<PaymentResponse> | Error) =>
    staleAttempt(CARD_CHALLENGE, 'master', mp, 0)
  const CHALLENGE_OPEN = { status: 'pending', status_detail: 'pending_challenge' }

  test('cartão com o desafio: resposta pendente com a URL dele; a tentativa fica aberta com o motivo, sem contar no teto de recusas', async () => {
    const { result, txs } = await initiate(CARD_CHALLENGE)
    expect(result).toMatchObject({ status: 'pending', desafio: { url: CHALLENGE_URL } })
    expect(result).not.toHaveProperty('recusa')
    expect(result).not.toHaveProperty('cartaoPausado')
    expect(txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { statusDetail: 'pending_challenge' },
    })
  })

  test('cartão aprovado sem desafio, e Pix: nada de desafio na resposta', async () => {
    expect((await initiate(CARD)).result).not.toHaveProperty('desafio')
    expect((await initiate(PIX)).result).not.toHaveProperty('desafio')
  })

  // P-1190: sem a página do banco, a tela esperava a order vencer (até 40 min) em "Confirmando".
  test('desafio sem URL que sirva: o desafio vai sem página (a tela não espera por ele) e o alerta vai ao log, só com o id da tentativa', async () => {
    const logError = vi.spyOn(payload.logger, 'error')
    const { result, txs } = await initiate({
      ...CARD_CHALLENGE,
      payment: { ...CARD_CHALLENGE.payment, token: 'tok_challenge_no_url' },
    })
    expect(result).toMatchObject({ status: 'pending' })
    expect((result as { desafio?: unknown }).desafio).toEqual({})
    // a tentativa fica aberta com o motivo: o próximo pagamento cancela o desafio antes de cobrar
    expect(txs[0]).toMatchObject({
      status: 'pending',
      mercadopago: { statusDetail: 'pending_challenge' },
    })
    expect(logError).toHaveBeenCalledWith({
      msg: 'ALERTA: desafio do 3DS sem URL do Mercado Pago: a cliente não o vê',
      transactionID: txs[0]!.id,
    })
  })

  test('desafio aberto agora (< 2 min) e a cliente paga com Pix → lido, cancelado no MP e só então o novo é criado', async () => {
    const { cart, old, paymentId } = await recentChallenge(CHALLENGE_OPEN)
    cancelPaid = async () => ({
      ...(await getPaid(paymentId)),
      status: 'cancelled',
      status_detail: 'canceled',
    })
    events = []
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    const fresh = txs.find((t) => t.id !== old.id)!
    expect(events).toEqual([
      `get:${paymentId}`,
      `cancel:${paymentId}`,
      `create:${fresh.mercadopago!.reference}`,
    ])
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
  })

  test('desafio aberto e outro cartão: o mesmo (o desafio antigo nunca segura a cliente por 40 min)', async () => {
    const { cart, old, paymentId } = await recentChallenge(CHALLENGE_OPEN)
    cancelPaid = async () => ({
      ...(await getPaid(paymentId)),
      status: 'cancelled',
      status_detail: 'canceled',
    })
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toMatchObject({ status: 'approved' })
    expect(txs.find((t) => t.id === old.id)!.status).toBe('cancelled')
    expect(txs).toHaveLength(2)
  })

  test('desafio concluído no banco no meio (o MP recusa cancelar) → lido de novo, pedido criado, 409 "já comprado", nada novo', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentChallenge(CHALLENGE_OPEN)
    const readOpen = getPaid
    cancelPaid = async () => {
      getPaid = async (id) => ({
        ...(await readOpen(id)),
        status: 'approved',
        status_detail: 'accredited',
      })
      throw Object.assign(new Error('cannot_cancel_order'), { status: 409 })
    }
    try {
      events = []
      const { result, txs } = await initiateOn(cart, PIX)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`, `get:${paymentId}`])
      expect(calls).toHaveLength(1)
      expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'succeeded']])
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('desafio concluído no meio, com um Pix aberto que não cancela → 409 "já comprado" (nunca 503 de troca), e o Pix vai ao cancelamento do carrinho comprado', async () => {
    const inventory = (await payload.findByID({ collection: 'products', id: productID })).inventory
    const { cart, old, paymentId } = await recentChallenge(CHALLENGE_OPEN)
    // Um Pix do mesmo carrinho com o QR mostrado (outra aba), e o desafio de volta a aberto.
    const second = await initiateOn(cart, PIX)
    const found = second.txs.find((t) => t.id !== old.id)!
    const pixId = `${Date.now()}9`
    const pix = await payload.update({
      collection: 'transactions',
      id: found.id,
      data: { mercadopago: { ...found.mercadopago, paymentId: pixId } },
    })
    await payload.update({
      collection: 'transactions',
      id: old.id,
      data: {
        status: 'pending',
        mercadopago: { ...old.mercadopago, paymentId, statusDetail: 'pending_challenge' },
      },
    })
    let challengeDone = false
    const challenge = {
      id: paymentId,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: 'master',
    }
    getPaid = async (id) =>
      id === paymentId
        ? { ...challenge, ...(challengeDone ? APPROVED : CHALLENGE_OPEN) }
        : {
            id,
            ...PIX_PENDING,
            transaction_amount: pix.amount! / 100,
            currency_id: 'BRL',
            external_reference: pix.mercadopago!.reference!,
            payment_method_id: 'pix',
          }
    cancelPaid = async (id) => {
      if (id === paymentId) challengeDone = true
      throw Object.assign(new Error('cannot_cancel_order'), { status: 409 })
    }
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    try {
      events = []
      const { result, txs } = await initiateOn(cart, CARD)
      expect(result).toMatchObject({ error: true, status: 409, message: PURCHASED })
      expect(events).toContain(`cancel:${pixId}`)
      expect(txs.find((t) => t.id === old.id)!.status).toBe('succeeded')
      expect(txs).toHaveLength(2)
    } finally {
      await payload.update({ collection: 'products', id: productID, data: { inventory } })
    }
  })

  test('desafio concluído no meio e aprovado com outro valor (sem pedido aqui) → 503, nada novo cobrado', async () => {
    const { cart, old } = await recentChallenge(CHALLENGE_OPEN)
    const readOpen = getPaid
    cancelPaid = async () => {
      getPaid = async (id) => ({
        ...(await readOpen(id)),
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: old.amount! / 100 + 1,
      })
      throw Object.assign(new Error('cannot_cancel_order'), { status: 409 })
    }
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ error: true, status: 503, message: UNCONFIRMED })
    expect(calls).toHaveLength(1)
    expect(txs).toHaveLength(1)
  })

  test('o cancelamento falha e a nova leitura diz que o desafio segue aberto → 503, nada criado, e o aviso no log', async () => {
    const { cart, old } = await recentChallenge(CHALLENGE_OPEN)
    cancelPaid = async () => {
      throw Object.assign(new Error('fetch failed'), { status: 0 })
    }
    const logWarn = vi.spyOn(payload.logger, 'warn')
    const { result, txs } = await initiateOn(cart, PIX)
    expect(result).toMatchObject({ error: true, status: 503, code: 'desafio_cancelamento' })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    expect(logWarn).toHaveBeenCalledWith({
      msg: 'Desafio do 3DS anterior não cancelado no Mercado Pago',
      transactionID: old.id,
    })
  })

  test('desafio concluído e em análise no cancelamento → 409 "sendo confirmado", nada novo', async () => {
    const { cart, old } = await recentChallenge(CHALLENGE_OPEN)
    cancelPaid = async (id) => ({
      ...(await getPaid(id)),
      status: 'in_process',
      status_detail: 'in_review',
    })
    const { result } = await initiateOn(cart, PIX)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(calls).toHaveLength(1)
  })

  test('cartão anterior recente, pendente sem desafio (em análise): segue o "sendo confirmado" de antes, sem ler nem cancelar', async () => {
    const first = await initiate(CARD)
    const { result } = await initiateOn(first.cart, PIX)
    expect(result).toEqual(refusedConfirming(first.txs[0]!.mercadopago!.reference!))
    expect(gotten).toEqual([])
    expect(events.filter((e) => e.startsWith('cancel:'))).toEqual([])
  })
})

/**
 * A conta do Mercado Pago na loja no ar (decisão 2 da parte 6): conferida em `GET /users/me`
 * antes do 1º pagamento de cada servidor. Conta de teste, resposta estranha ou o MP sem
 * responder: só o pagamento fica indisponível (503 com código próprio), sem tentativa nem order,
 * com o aviso ao dono no máximo 1 vez por hora; nunca derruba o servidor.
 */
describe('conta do Mercado Pago na loja no ar', () => {
  const UNAVAILABLE = {
    error: true,
    status: 503,
    code: 'pagamento_indisponivel',
    message:
      'Pagamento indisponível no momento. Nada foi cobrado. Tente de novo em alguns minutos.',
  }
  const IP = { 'x-forwarded-for': '203.0.113.200' }
  const readAccount = () => events.filter((e) => e === 'conta').length

  async function payNow(paymentData: unknown = CARD) {
    const cart = await payload.create({
      collection: 'carts',
      data: { customer: buyer.id, items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
    })
    return initiateOn(cart, paymentData, IP)
  }

  const cleanup = async () => {
    resetMercadoPagoAccountCheck()
    resetRateLimiters()
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'ownerAlarm:%' or key like 'card%' or key like 'payment%'`,
    )
    await clearPaymentJobs(payload)
  }
  beforeEach(async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://www.setetoco.com.br')
    await cleanup()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await cleanup()
  })

  test('conta real: o pagamento segue, e a conta é lida 1 vez só neste servidor', async () => {
    const first = await payNow()
    expect(first.result).toMatchObject({ status: 'approved' })
    const second = await payNow(PIX)
    expect(second.result).toMatchObject({ status: 'pending', pix: { qrCode: 'copia-e-cola' } })
    expect(readAccount()).toBe(1)
    expect(events.indexOf('conta')).toBeLessThan(events.findIndex((e) => e.startsWith('create:')))
  })

  test.each([
    ['conta de teste (marca test_user)', { id: 1, site_id: 'MLB', tags: ['test_user', 'normal'] }],
    ['sem id', { site_id: 'MLB', tags: ['normal'] }],
    ['id em texto', { id: '1', site_id: 'MLB', tags: ['normal'] }],
    ['de fora do Brasil', { id: 1, site_id: 'MLA', tags: ['normal'] }],
    ['sem a lista de marcas', { id: 1, site_id: 'MLB' }],
    ['marca que não é texto', { id: 1, site_id: 'MLB', tags: [1] }],
    ['corpo vazio (o SDK troca o ilegível por {})', {}],
    ['nada', null],
  ])('%s: pagamento indisponível, nada criado nem cobrado', async (_name, body) => {
    account = async () => body
    const logError = vi.spyOn(payload.logger, 'error')
    for (const paymentData of [CARD, PIX]) {
      const { result, txs } = await payNow(paymentData)
      expect(result).toEqual(UNAVAILABLE)
      expect(txs).toHaveLength(0)
    }
    expect(calls).toHaveLength(0)
    // A falha vale por um tempo: o 2º pagamento não leu a conta de novo.
    expect(readAccount()).toBe(1)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('conta do Mercado Pago') }),
    )
    // Nada da conta no log (o /users/me traz dados pessoais).
    expect(JSON.stringify(logError.mock.calls)).not.toContain('MLA')
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'mp-conta' }])
  })

  test('MP sem responder na conta: pagamento indisponível, e a resposta volta (nada derruba o servidor)', async () => {
    account = async () => {
      throw Object.assign(new Error('fetch failed'), { status: 0 })
    }
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const { result, txs } = await payNow()
    expect(result).toEqual(UNAVAILABLE)
    expect(txs).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('passado o tempo da falha, lê de novo; o aviso ao dono sai 1 vez só na hora', async () => {
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['test_user'] })
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    expect((await payNow()).result).toEqual(UNAVAILABLE)
    const realNow = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ACCOUNT_RETRY_MS + 1_000)
    expect((await payNow()).result).toEqual(UNAVAILABLE)
    expect(readAccount()).toBe(2)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'mp-conta' }])
    // A conta corrigida (o token trocado na hospedagem reinicia o servidor; aqui, a mesma leitura).
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['normal'] })
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 2 * (ACCOUNT_RETRY_MS + 1_000))
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
  })

  test('pagamentos ao mesmo tempo esperam a mesma leitura da conta', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    account = async () => {
      await gate
      return { id: 1, site_id: 'MLB', tags: ['normal'] }
    }
    const both = Promise.all([payNow(), payNow(PIX)])
    await new Promise((resolve) => setTimeout(resolve, 200))
    release()
    const [card, pix] = await both
    expect(card.result).toMatchObject({ status: 'approved' })
    expect(pix.result).toMatchObject({ status: 'pending' })
    expect(readAccount()).toBe(1)
  })

  test('fora da loja no ar (dev, testes, perf local): a conta nunca é lida', async () => {
    vi.unstubAllEnvs()
    account = async () => ({ id: 1, site_id: 'MLB', tags: ['test_user'] })
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOCAL_PRODUCTION_TEST', '1')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'http://localhost:3999')
    expect((await payNow()).result).toMatchObject({ status: 'approved' })
    expect(readAccount()).toBe(0)
  })
})
