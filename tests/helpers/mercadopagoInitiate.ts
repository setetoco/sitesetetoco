import { type PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'

import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type {
  MercadoPagoGateway,
  GatewayCreateInput,
  PaymentResponse,
} from '@/payments/mercadopago/client'
import type { CheckoutDeps } from '@/payments/mercadopago/initiatePayment'
import type { Cart, Shipping as ShippingDoc, User } from '@/payload-types'

import { checkoutData } from './checkoutData'
import { deleteDocsCreatedSince } from './cleanup'
import { paymentPass } from './fakeSiteverify'
import { FAKE_TURNSTILE_TOKEN } from './fakeTurnstile'
import { fakeMedia } from './media'
import { shippingData } from './shippingData'

/**
 * O preparo comum dos testes do `initiate` do Mercado Pago (`tests/int/mercadopago-initiate-*`):
 * a cliente, o produto, o painel "Frete", o MP falso e as dependências do checkout sem rede.
 *
 * Iniciar pagamento: valor do banco, transação `pending` criada antes do pagamento,
 * idempotência pela transação, Pix com desconto e validade de 1 h, erros em PT-BR.
 *
 * Cada arquivo de teste chama `setupInitiateTests` no topo e põe, ele mesmo, o `vi.mock` do
 * `kick` (no arquivo de teste, o `vi.mock` sobe para antes de todos os imports).
 */
export let payload: Payload
const startedAt = new Date()
export let productID: number
/** A cliente logada que paga (compra só com conta, D-0036): dona dos carrinhos dos testes. */
export let buyer: User
export const BUYER_EMAIL = `comprador-${Date.now()}@exemplo.com.br`
export const CPF = '12345678909'
/** Preço do único produto dos carrinhos daqui. */
export const PRICE_CENTS = 5000

type Call = {
  body: GatewayCreateInput
  key: string
  /** Identificação do aparelho (cabeçalho X-Meli-Session-Id). */
  meliSessionId?: string
  txStatusAtCall?: string
  /** Meio de pagamento já gravado na transação quando o pagamento chega ao MP. */
  txMethodAtCall?: string | null
}

/**
 * O que os testes trocam no meio do caminho (o MP falso, a Cloudflare, o ViaCEP e o Melhor
 * Envio falsos, e o `req` antes do initiate). Volta ao padrão antes de cada teste.
 */
export type Knobs = {
  calls: Call[]
  fail: Error | null
  /** Roda dentro da criação no MP falso, antes da resposta (o que acontece no meio dela). */
  duringCreate: ((reference: string | undefined) => Promise<void>) | null
  /** A validade que o MP falso devolve na criação de um Pix (por padrão, daqui a 1 h). */
  pixExpiry: () => string | undefined
  /** O que o MP falso troca na resposta da criação de um Pix (ex.: criado sem código, P-1106). */
  createdPix: Partial<PaymentResponse> | null
  // O mesmo para o cartão: o MP devolve um cartão com a forma da order sem código (defensivo).
  createdCard: Partial<PaymentResponse> | null
  search: (reference: string) => Promise<{ status?: string; payment_method_id?: string }[]>
  /** Leitura de um pagamento no MP (cartão antigo sem confirmação do webhook). */
  gotten: string[]
  getPaid: (id: string) => Promise<Partial<PaymentResponse>>
  /** Cancelamento de um pagamento no MP (Pix antigo trocado por um pagamento novo). */
  cancelPaid: (id: string) => Promise<Partial<PaymentResponse>>
  /** Chamadas ao MP na ordem em que chegaram: `get:<id>`, `cancel:<id>`, `create:<referência>`, `conta`. */
  events: string[]
  /** A conta do MP (`GET /users/me`) que o MP falso devolve: a real da loja por padrão. */
  account: () => Promise<unknown>
  /** Resposta da Cloudflare ao `siteverify` falso: aceita por padrão. */
  siteverify: () => Promise<Response>
  /** ViaCEP falso: o CEP das fixtures (`checkoutData`) é São Paulo/SP. */
  viaCep: () => Response
  /** Melhor Envio falso: PAC R$ 18,27 e SEDEX R$ 23,50 (o frete visto das fixtures). */
  melhorEnvio: () => Response
  /** O que o teste faz no `req` antes do initiate (ex.: a chegada marcada pelo envelope). */
  beforeInitiate: ((req: PayloadRequest) => void) | undefined
}
/** Lê e troca a variável do arquivo de teste que faz as vezes de um dos `Knobs`. */
type Link<T> = readonly [get: () => T, set: (value: T) => void]
export type KnobLinks = { [K in keyof Knobs]?: Link<Knobs[K]> }
/** Os `Knobs` de agora: cada um ligado à variável do arquivo de teste, ou guardado aqui. */
const mp = {} as Knobs

/** Busca por `external_reference` no MP (reconciliação da tentativa anterior do carrinho). */
export let searched: string[]
/** A data da tentativa que cada busca recebeu (a janela da busca fica em volta dela). */
export let searchedAt: string[]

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
export const CHALLENGE_URL =
  'https://www.mercadopago.com.br/auth/card/validation/pages/remedies/teste?display_mode=self_hosted'

/**
 * O id da order que o MP falso cria para cada chave de idempotência (a referência da
 * tentativa): a mesma chave dá a mesma order, e cada rodada ids novos (o id do pagamento é
 * único no banco, P-1123, e uma rodada abortada pode deixar tentativas para trás).
 */
export const RUN = Date.now()
const createdIds = new Map<string, string>()
export const paymentIdOf = (key: string): string => {
  if (!createdIds.has(key)) createdIds.set(key, `${RUN}${createdIds.size}`)
  return createdIds.get(key)!
}

export const fakeGateway = (): MercadoPagoGateway => ({
  async createPayment(body, key, opts) {
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      where: { 'mercadopago.reference': { equals: body.external_reference } },
    })
    mp.events.push(`create:${body.external_reference}`)
    mp.calls.push({
      body,
      key,
      meliSessionId: opts?.meliSessionId,
      txStatusAtCall: docs.length === 1 ? docs[0]!.status : undefined,
      txMethodAtCall: docs.length === 1 ? docs[0]!.mercadopago?.paymentMethodId : undefined,
    })
    await mp.duringCreate?.(body.external_reference)
    if (mp.fail) throw mp.fail
    const pix = body.payment_method_id === 'pix'
    // Cartão que o MP recusa ou cancela já na resposta (201 com status final).
    const final = CARD_OUTCOME[body.token ?? '']
    return {
      id: paymentIdOf(key),
      status: final?.status ?? (pix ? 'pending' : 'approved'),
      status_detail: final?.detail ?? (pix ? 'pending_waiting_transfer' : 'accredited'),
      payment_method_id: body.payment_method_id,
      date_of_expiration: pix ? mp.pixExpiry() : undefined,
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
      ...(pix && mp.createdPix ? mp.createdPix : {}),
      ...(!pix && mp.createdCard ? mp.createdCard : {}),
    } as never
  },
  async getPayment(id) {
    mp.gotten.push(id)
    mp.events.push(`get:${id}`)
    return mp.getPaid(id) as never
  },
  async cancelPayment(id) {
    mp.events.push(`cancel:${id}`)
    return mp.cancelPaid(id) as never
  },
  async getAccount() {
    mp.events.push('conta')
    return mp.account()
  },
  async searchPayments(reference, attemptCreatedAt) {
    searched.push(reference)
    searchedAt.push(new Date(attemptCreatedAt).toISOString())
    return mp.search(reference) as never
  },
})

/** Vezes que o adaptador montou o cliente do MP (0 = nem chegou ao Mercado Pago). */
export let gatewayBuilt: number
/** Corpos (segredo, token, IP) que chegaram ao `siteverify` falso. */
export let siteverified: Record<string, string>[]

export const VIACEP = 'http://viacep.teste'
const ME = 'http://melhorenvio.teste'
/** URLs que a cotação do frete chamou (ViaCEP e Melhor Envio falsos). */
export let quoted: string[]
export const meService = (id: number, price = id === 1 ? '18.27' : '23.50') => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price,
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
})

/** Dependências do checkout sem rede: Turnstile, ViaCEP e Melhor Envio falsos. */
export const checkoutDeps = (): CheckoutDeps => ({
  fetch: (async (_url: string, init: RequestInit) => {
    siteverified.push(Object.fromEntries(new URLSearchParams(init.body as URLSearchParams)))
    return mp.siteverify()
  }) as unknown as typeof fetch,
  now: () => new Date(),
  turnstileSecret: 'segredo-do-teste',
  quote: {
    fetch: (async (url: string) => {
      const href = String(url)
      quoted.push(href)
      if (href.startsWith(VIACEP)) return mp.viaCep()
      if (href.startsWith(ME)) return mp.melhorEnvio()
      throw new Error(`URL inesperada no teste: ${href}`)
    }) as unknown as typeof fetch,
    melhorEnvio: { token: 'x', baseUrl: ME, contactEmail: 'loja@exemplo.com.br' },
    viaCepBaseUrl: VIACEP,
    now: new Date(),
  },
})

export const adapter = mercadoPagoAdapter({
  gateway: () => {
    gatewayBuilt++
    return fakeGateway()
  },
  checkoutDeps,
})

export async function initiate(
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

/**
 * O que a tela manda além do pagamento, válido por padrão: contato, entrega, frete
 * visto, total dos produtos visto, token do Turnstile, o código do clique e, no cartão, o
 * CPF do titular.
 * O teste sobrescreve (`campo: undefined` tira o campo). Corpo que não é objeto vai
 * como está.
 */
export function withCheckout(paymentData: unknown, seenProductsCents: number): unknown {
  if (!paymentData || typeof paymentData !== 'object') return paymentData
  const data = paymentData as Record<string, unknown>
  const payment = data.payment as Record<string, unknown> | undefined
  const { contact, delivery, shipping } = checkoutData()
  return {
    contact,
    delivery,
    shipping: { service: shipping.service, seenCents: shipping.cents },
    seenProductsCents,
    turnstileToken: FAKE_TURNSTILE_TOKEN,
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
export async function initiateOn(
  cart: Cart,
  paymentData: unknown,
  headers: Record<string, string> = {},
  billingAddress: unknown = {},
  user?: User | null,
) {
  const who = user === undefined ? await ownerOf(cart) : user
  const req = await createLocalReq(who ? { user: who } : {}, payload)
  req.headers = new Headers(headers)
  mp.beforeInitiate?.(req)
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

/**
 * O preparo de cada arquivo de teste: os ganchos de antes (a cliente, o produto, o painel
 * "Frete" e os `Knobs` no padrão) e de depois. `links` liga aos `Knobs` as variáveis do
 * arquivo que os testes dele leem e trocam (`fail = …` no teste muda o MP falso daqui).
 */
export function setupInitiateTests(links: KnobLinks): void {
  for (const [key, [get, set]] of Object.entries(links) as [keyof Knobs, Link<unknown>][]) {
    Object.defineProperty(mp, key, { get, set, enumerable: true })
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    buyer = await payload.create({
      collection: 'users',
      data: { email: BUYER_EMAIL, password: 'senha-de-teste', roles: ['customer'] },
      // Como no cadastro da loja: num banco sem contas (o da CI), a 1ª viraria admin (`ensureFirstUserIsAdmin`).
      context: { publicSignup: true },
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

  beforeEach(() => {
    gatewayBuilt = 0
    mp.siteverify = async () => Response.json(paymentPass())
    siteverified = []
    quoted = []
    mp.viaCep = () => Response.json({ cep: '01310-100', localidade: 'São Paulo', uf: 'SP' })
    mp.melhorEnvio = () => Response.json([meService(1), meService(2)])
    mp.calls = []
    mp.fail = null
    mp.duringCreate = null
    mp.createdPix = null
    mp.createdCard = null
    mp.pixExpiry = () => new Date(Date.now() + 60 * 60_000).toISOString()
    searched = []
    searchedAt = []
    mp.search = async () => []
    mp.gotten = []
    mp.getPaid = async () => {
      throw new Error('não usado aqui')
    }
    mp.events = []
    mp.account = async () => ({ id: 123456, site_id: 'MLB', tags: ['normal'] })
    // O MP cancela o Pix pendente da transação com esse id (`by_collector`: quem cancelou foi a loja).
    mp.cancelPaid = async (id) => {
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
      await payload.db.updateGlobal({
        slug: 'shipping',
        data: { originCep, handlingDays, services },
      })
    }
    await deleteDocsCreatedSince(startedAt)
  })
}

/** O formato do erro do banco (`DrizzleQueryError`): nome `Error`, parâmetros na mensagem, código em `cause`. */
export const databaseError = (code: string) =>
  Object.assign(new Error('Failed query: update …\nparams: cliente@exemplo.com.br'), {
    cause: Object.assign(new Error('banco indisponível'), { code }),
  })

/** A gravação do pagamento na transação (depois do createPayment) falha uma vez. */
export function failPaymentWrite(error: Error) {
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

export const PIX = { payment: { method: 'pix' }, payer: { cpf: CPF } }
export const CARD = {
  payment: { method: 'card', token: 'tok_1', paymentMethodID: 'master', installments: 1 },
  payer: { cpf: CPF },
}
// Sem prometer e-mail: a loja só manda e-mail de pedido na etapa 12.
export const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
export const IN_PROGRESS =
  'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
export const PURCHASED = 'Este carrinho já foi comprado.'
// Texto do dono (23/12/2026): o carrinho segue recusado, então "tente de novo" não resolve.
const UNCONFIRMED =
  'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
/**
 * O 503 da tentativa anterior não confirmada, com o `code` próprio (P-1112): a tela, sem botão de
 * pagar, consulta a rota `/checkout/anterior`. Corpo inteiro: nada mais sai.
 */
export const REFUSED_UNCONFIRMED = {
  error: true,
  status: 503,
  message: UNCONFIRMED,
  code: 'conferindo_anterior',
}
/**
 * As 2 recusas de tentativa em curso, com o `code` que a tela lê (sem ele, ela manda ao
 * carrinho) e a referência da tentativa que está em curso (a tela espera por ela). Corpo
 * inteiro: nenhum outro campo sai na resposta.
 */
export const refusedConfirming = (reference: string) => ({
  error: true,
  status: 409,
  message: CONFIRMING,
  code: 'confirmando',
  details: { reference },
})
export const refusedInProgress = (reference: string) => ({
  error: true,
  status: 409,
  message: IN_PROGRESS,
  code: 'em_andamento',
  details: { reference },
})
// Texto do dono (17/12/2026, P-1106): o Pix criado sem código ainda (o MP o gera depois).
const PIX_GENERATING =
  'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.'
export const refusedGenerating = (reference: string) => ({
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
export const GENERATING = {
  status: 'in_process',
  status_detail: 'in_process',
  awaiting_code: true as const,
}

/** Envelhece a transação pela Local API (sem relógio falso): "criada há `minutes` min". */
export async function age(id: number, minutes: number) {
  await payload.update({
    collection: 'transactions',
    id,
    data: { createdAt: new Date(Date.now() - minutes * 60_000).toISOString() },
  })
}

/** Consulta das tentativas do carrinho feita pelo initiatePayment (antes de cobrar). */
export function attemptsQuery(args: { collection: string; where?: unknown }) {
  const where = JSON.stringify(args.where)
  return (
    args.collection === 'transactions' && where.includes('"cart"') && where.includes('"status"')
  )
}

/** Pix anterior com QR mostrado (`pending` com `paymentId`) há 3 min; idem. */
export const stalePix = (mp: Partial<PaymentResponse> | Error) => staleAttempt(PIX, 'pix', mp)

/** Pix anterior com QR mostrado agora mesmo (menos de 2 min); idem. */
export const recentPix = (mp: Partial<PaymentResponse> | Error) => staleAttempt(PIX, 'pix', mp, 0)

let staleSeq = 0

/**
 * Pagamento anterior cobrado (`pending` com `paymentId`, sem notícia do webhook) há
 * `minutesAgo` min (3 por padrão); o MP agora responde `mp` (ou falha) quando o pagamento é lido.
 */
export async function staleAttempt(
  paymentData: unknown,
  methodId: string,
  answer: Partial<PaymentResponse> | Error,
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
  mp.getPaid = async () => {
    if (answer instanceof Error) throw answer
    return {
      id: paymentId,
      transaction_amount: old.amount! / 100,
      currency_id: 'BRL',
      external_reference: old.mercadopago!.reference!,
      payment_method_id: methodId,
      ...answer,
    }
  }
  return { cart: first.cart, old, paymentId }
}

/** Pix pendente no MP (QR mostrado e ainda não pago). */
export const PIX_PENDING = { status: 'pending', status_detail: 'pending_waiting_transfer' }
/** Pagamento aprovado no MP (Pix pago ou cartão aprovado). */
export const APPROVED = { status: 'approved', status_detail: 'accredited' }
