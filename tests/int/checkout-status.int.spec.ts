// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/checkout/estado/route'
import { refusalKindOf } from '@/lib/checkout/cardMessages'
import { checkoutStatusReader, MP_UNANSWERED } from '@/lib/checkout/status'
import { saoPauloDayKey } from '@/lib/locale'
import { orderTotals } from '@/lib/payment'
import { countLateCardRefusal } from '@/lib/rateLimit/cardRefusals'
import { ORDER_CODE_PATTERN } from '@/lib/orderCode'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type {
  MercadoPagoGateway,
  PaymentResponse,
  PaymentSearchResult,
} from '@/payments/mercadopago/client'
import {
  NOT_FOUND_IN_MP,
  PREVIOUS_ATTEMPT_GRACE_MS,
  settlePayment,
} from '@/payments/mercadopago/settle'
import type { Transaction } from '@/payload-types'
import config from '@/payload.config'

import { BUYER_CPF, checkoutData, storedCheckoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs, queuedOwnerAlerts, runOtherPixJobs } from '../helpers/paymentQueue'

/** O "adiantar a fila" (o `after` do Next), espiado: o teste roda a fila na mão. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))
/** O MP da rota: o mesmo falso do leitor (o `test:int` nunca fala com o Mercado Pago). */
const routeMp = vi.hoisted(() => ({ gateway: null as null | (() => unknown) }))
vi.mock('@/payments/mercadopago/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/payments/mercadopago/client')>()),
  mercadoPagoGateway: () => routeMp.gateway!(),
}))
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * Etapa 11, tarefa 8: estado da compra pela referência da tentativa
 * (`GET /checkout/estado?ref=`): lido da transação e do pedido; pendente sem
 * notícia há mais de 10 s → no máximo 1 leitura no MP a cada 10 s por referência,
 * aplicada como o webhook (sem `paymentId`, o pagamento é buscado pela referência).
 * Nada pessoal na resposta (só primeiro nome e cidade/UF).
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let productID: number
const EMAIL = `cliente-estado-${stamp}@exemplo.com.br`
const PASSWORD = 'senha-de-teste-longa'
/** A dona das tentativas do arquivo, e outra cliente. */
let buyer: number
let stranger: number
let buyerToken: string
let strangerToken: string

/** Relógio do leitor (ms): os testes o põem a N s da criação da transação. */
let clock: number
/** Ids lidos no MP falso, na ordem. */
let reads: string[]
/** Resposta do MP falso para a leitura de um pagamento. */
let mp: (id: string) => Partial<PaymentResponse> | Promise<Partial<PaymentResponse>>
/** Referências buscadas no MP falso, na ordem. */
let searches: string[]
/** A data da tentativa que cada busca recebeu. */
let searchDates: string[]
/** Resposta do MP falso para a busca pela referência. */
let found: (reference: string) => PaymentSearchResult[]
/** Cancelamentos pedidos ao MP falso, na ordem, e a resposta dele. */
let cancels: string[]
let cancelPaid: (id: string) => Partial<PaymentResponse>

const gateway = (): MercadoPagoGateway => ({
  createPayment: async () => {
    throw new Error('não usado aqui')
  },
  getPayment: async (id) => {
    reads.push(id)
    return (await mp(id)) as PaymentResponse
  },
  // Só o pagamento da loja no ar confere a conta (account.ts): aqui, nunca.
  getAccount: async () => {
    throw new Error('não usado aqui')
  },
  cancelPayment: async (id) => {
    cancels.push(id)
    return cancelPaid(id) as PaymentResponse
  },
  searchPayments: async (reference, attemptCreatedAt) => {
    searches.push(reference)
    searchDates.push(new Date(attemptCreatedAt).toISOString())
    return found(reference)
  },
})

let read: ReturnType<typeof checkoutStatusReader>
const status = (reference: string) => read(payload, reference, buyer)
/** O estado lido, com os campos: nem 404, nem "não sei". */
function fields(result: Awaited<ReturnType<typeof status>>) {
  if (!result || result === MP_UNANSWERED) throw new Error(`sem estado: ${String(result)}`)
  return result
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const account = async (email: string) => {
    const { id } = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
      // Num banco sem contas, a 1ª viraria admin.
      context: { publicSignup: true },
    })
    const token = await sessionToken(payload, { email, password: PASSWORD })
    return [id, token] as const
  }
  ;[buyer, buyerToken] = await account(EMAIL)
  ;[stranger, strangerToken] = await account(`outra-estado-${stamp}@exemplo.com.br`)
  const photo = await fakeMedia(payload, 'Foto do estado da compra')
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela estado ${stamp}`,
        slug: `vela-estado-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 100,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
})

beforeEach(() => {
  reads = []
  mp = () => {
    throw new Error('MP não configurado no teste')
  }
  searches = []
  searchDates = []
  found = () => {
    throw new Error('MP não configurado no teste')
  }
  cancels = []
  cancelPaid = () => {
    throw new Error('não usado aqui')
  }
  read = checkoutStatusReader({ gateway, now: () => clock })
  routeMp.gateway = gateway
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

type AttemptOptions = {
  method?: 'pix' | 'card'
  status?: Transaction['status']
  /** `null`: o MP não respondeu à criação (a transação fica sem `paymentId`). */
  paymentId?: null
  statusDetail?: string
  /** O carrinho da tentativa (sem ele, nenhum). */
  cart?: number
}

/**
 * Id do pagamento único no banco de teste: o relógio com um contador. Com um número aleatório
 * somado ao relógio, dois Pix do arquivo podiam ter o mesmo id, e o `settlePayment` ignora o
 * pagamento cujo id está em duas tentativas (o cancelamento não fechava a tentativa: teste
 * instável, 11/12/2026).
 */
let paymentSeq = 0
const nextPaymentId = () => `${Date.now()}${String(++paymentSeq % 1000).padStart(3, '0')}`

/**
 * Tentativa gravada como o `initiatePayment` grava (entrega, frete, contato, itens) e
 * o relógio do leitor 1 s depois da criação. Pix R$ 118,50; cartão R$ 123,50.
 */
async function attempt(opts: AttemptOptions = {}) {
  const { method = 'pix', status = 'pending' } = opts
  const reference = crypto.randomUUID()
  /** Id do pagamento no MP: a transação o guarda, salvo com `paymentId: null`. */
  const paymentId = nextPaymentId()
  // Com o CPF do comprador no contato, como o `initiatePayment` grava.
  const { contact, delivery, shipping } = storedCheckoutData()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customer: buyer,
      amount: method === 'pix' ? 11850 : 12350,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status,
      ...(opts.cart ? { cart: opts.cart } : {}),
      mercadopago: {
        reference,
        ...(opts.paymentId === null
          ? {}
          : { paymentId, paymentMethodId: method === 'pix' ? 'pix' : 'visa' }),
        ...(opts.statusDetail ? { statusDetail: opts.statusDetail } : {}),
      },
      items: [{ product: productID, quantity: 2, title: 'Vela de sete dias', unitPrice: 5000 }],
      delivery,
      shipping,
      contact,
    },
  })
  const created = Date.parse(tx.createdAt)
  clock = created + 1_000
  /** Pagamento do MP desta tentativa (o mesmo valor, a mesma referência). */
  const payment = (change: Partial<PaymentResponse> = {}): Partial<PaymentResponse> => ({
    id: paymentId,
    status: 'pending',
    status_detail: 'pending_waiting_transfer',
    external_reference: reference,
    transaction_amount: tx.amount! / 100,
    currency_id: 'BRL',
    payment_method_id: method === 'pix' ? 'pix' : 'visa',
    ...change,
  })
  return { tx, reference, paymentId, created, payment }
}

const pixShown = (expiresAt: string) => ({
  date_of_expiration: expiresAt,
  point_of_interaction: {
    transaction_data: { qr_code: 'copia-e-cola', qr_code_base64: 'aW1n', ticket_url: 'x' },
  },
})

/** Pedido criado pelo caminho do webhook (`settlePayment` com o pagamento aprovado). */
async function paid(a: Awaited<ReturnType<typeof attempt>>) {
  const result = await settlePayment(
    await createLocalReq({}, payload),
    a.payment({ status: 'approved', status_detail: 'accredited' }) as PaymentResponse,
  )
  expect(result).toBe('order-created')
  const tx = await payload.findByID({ collection: 'transactions', id: a.tx.id, depth: 0 })
  return tx.order as number
}

/** O código do pedido (decisão 7 da parte 5): é o que o estado devolve, nunca o id do banco. */
const codeOf = async (orderID: number) =>
  (await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })).code

/** A consulta da tela com o login da dona; `token` nulo: sem login. */
const get = (query: string, token: string | null = buyerToken) =>
  route.GET(
    new Request(`http://localhost/checkout/estado${query}`, {
      headers: token ? { Authorization: `JWT ${token}` } : {},
    }),
  )

describe('GET /checkout/estado', () => {
  test.each([
    ['sem ref', ''],
    ['ref vazia', '?ref='],
    ['ref fora do formato UUID', '?ref=123'],
    ['ref com texto a mais', `?ref=${crypto.randomUUID()}x`],
  ])('%s → 400, sem cache', async (_, query) => {
    const res = await get(query)
    expect(res.status).toBe(400)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  test('ref desconhecida → 404, sem cache', async () => {
    const res = await get(`?ref=${crypto.randomUUID()}`)
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  test('ref de uma tentativa → 200 com o estado, sem cache', async () => {
    const { reference } = await attempt({ statusDetail: 'pending_waiting_transfer' })
    const res = await get(`?ref=${reference}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    // O `status_detail` cru fica no servidor (P-1132).
    expect(await res.json()).toEqual({ estado: 'aguardando' })
  })

  // D-0093: a referência não basta. Sem login, a tela pede para entrar; outra conta recebe a mesma
  // resposta da compra que não existe.
  test('sem login → 401 sem nada da compra, exista ela ou não', async () => {
    const { reference } = await attempt({ statusDetail: 'pending_waiting_transfer' })
    for (const ref of [reference, crypto.randomUUID()]) {
      const res = await get(`?ref=${ref}`, null)
      expect(res.status).toBe(401)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.text()).toBe('')
    }
  })

  test('com o login de outra conta → o mesmo 404 da compra que não existe', async () => {
    const a = await attempt({ method: 'card' })
    await paid(a)
    expect((await (await get(`?ref=${a.reference}`)).json()).estado).toBe('pago')
    const res = await get(`?ref=${a.reference}`, strangerToken)
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.text()).toBe('')
  })

  test('outra conta pergunta por uma tentativa pendente → nem o Mercado Pago é lido', async () => {
    const a = await attempt()
    clock = a.created + 11_000
    mp = () => a.payment()
    expect(await read(payload, a.reference, stranger)).toBeNull()
    expect(reads).toEqual([])
    await status(a.reference)
    expect(reads).toEqual([a.paymentId])
  })
})

describe('GET /checkout/estado com o banco fora', () => {
  // O `auth` do Payload engole a falha do banco e responde "sem conta": a dona logada iria a "Entrar".
  test('o login que não pôde ser lido → 503, nunca 401: a tela segue conferindo', async () => {
    const down = () => Promise.reject(new Error('banco indisponível'))
    const spies = [
      vi.spyOn(payload, 'findByID').mockImplementation(down),
      vi.spyOn(payload.db, 'findOne').mockImplementation(down),
      vi.spyOn(payload.db, 'find').mockImplementation(down),
      vi.spyOn(payload.db, 'count').mockImplementation(down),
    ]
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await get(`?ref=${crypto.randomUUID()}`)).status).toBe(503)
    } finally {
      for (const spy of spies) spy.mockRestore()
      log.mockRestore()
    }
  })

  test('→ 503 sem cache, e o log leva só o nome e o código do erro, sem a mensagem', async () => {
    // O erro do banco repete na mensagem os parâmetros da consulta (aqui, a referência).
    const reference = crypto.randomUUID()
    const find = vi.spyOn(payload, 'find').mockRejectedValue(
      Object.assign(new Error(`Failed query: select …\nparams: ${reference}`), {
        cause: Object.assign(new Error('banco indisponível'), { code: '57P01' }),
      }),
    )
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await get(`?ref=${reference}`)
      expect(res.status).toBe(503)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(log.mock.calls).toEqual([
        ['Estado da compra: falhou', { errorName: 'Error', code: '57P01' }],
      ])
    } finally {
      find.mockRestore()
      log.mockRestore()
    }
  })
})

describe('estado a partir da transação e do pedido', () => {
  test.each<[string, string, AttemptOptions]>([
    ['Pix com QR mostrado', 'aguardando', { statusDetail: 'pending_waiting_transfer' }],
    ['tentativa sem resposta do MP há menos de 10 s', 'aguardando', { paymentId: null }],
    ['sendo liquidada pelo webhook', 'aguardando', { status: 'processing' }],
    [
      'cartão aprovado, pedido ainda não criado',
      'aguardando',
      { method: 'card', statusDetail: 'accredited' },
    ],
    ['cartão em análise', 'em_analise', { method: 'card', statusDetail: 'pending_review_manual' }],
    // O desafio do 3DS à espera da cliente (D-0039): nada foi decidido ainda, não é análise.
    [
      'cartão com o desafio do 3DS aberto',
      'aguardando',
      { method: 'card', statusDetail: 'pending_challenge' },
    ],
    [
      'cartão recusado',
      'recusado',
      { method: 'card', status: 'failed', statusDetail: 'cc_rejected_high_risk' },
    ],
    [
      'cartão recusado pelo banco',
      'recusado',
      { method: 'card', status: 'failed', statusDetail: 'cc_rejected_other_reason' },
    ],
    ['Pix recusado', 'recusado', { status: 'failed', statusDetail: 'rejected_by_bank' }],
    // O MP recusou a criação: sem o motivo gravado, sem categoria (a Confirmação usa o geral).
    ['cartão recusado sem o motivo gravado', 'recusado', { method: 'card', status: 'failed' }],
    // Sem o meio gravado (a tentativa nunca chegou ao MP), o recusado sai sem a forma.
    ['tentativa recusada sem o meio gravado', 'recusado', { status: 'failed', paymentId: null }],
    ['Pix vencido', 'expirado', { status: 'expired', statusDetail: 'expired' }],
    ['Pix cancelado', 'cancelado', { status: 'cancelled', statusDetail: 'by_collector' }],
    // A tentativa devolvida, sem pedido nem marca de dinheiro, não é mais paga.
    ['pagamento reembolsado', 'cancelado', { status: 'refunded' }],
  ])('%s → %s (sem ler o MP)', async (_, estado, opts) => {
    const { reference } = await attempt(opts)
    const result = await status(reference)
    expect(result).toEqual({
      estado,
      // Só o recusado leva a categoria do motivo (nunca o `status_detail` cru, P-1132) e a forma:
      // a Confirmação escolhe o texto por elas.
      ...(estado === 'recusado' && opts.statusDetail
        ? { recusa: refusalKindOf(opts.statusDetail) }
        : {}),
      ...(estado === 'recusado' && opts.paymentId !== null ? { forma: opts.method ?? 'pix' } : {}),
    })
    expect(reads).toEqual([])
    expect(searches).toEqual([])
  })

  // P-1129: a tentativa fechada que o MP aprovou depois (marcada "aprovado sem pedido") nunca
  // diz "cancelado" nem "vencido": o dinheiro entrou, e o dono confere (D-0045).
  test.each(['cancelled', 'expired'] as const)(
    'tentativa %s marcada "aprovado sem pedido" → conferindo (sem ler o MP; nunca a promessa do nº do pedido, 2.2)',
    async (closed) => {
      const { tx, reference } = await attempt({ status: closed })
      await payload.update({
        collection: 'transactions',
        id: tx.id,
        data: { paymentIssue: 'aprovado sem pedido' },
      })
      expect(await status(reference)).toEqual({ estado: 'conferindo' })
      expect(reads).toEqual([])
    },
  )

  // O dinheiro voltou inteiro, e a loja já deixa comprar: "não pague de novo" seria mentira.
  test.each([
    ['cancelled', 'aprovado sem pedido'],
    ['refunded', 'valor diferente'],
    ['refunded', null],
    ['failed', null],
  ] as const)('%s, marca %s, reembolsada inteira → devolvido', async (closed, paymentIssue) => {
    const { tx, reference } = await attempt({ status: closed, statusDetail: 'refunded' })
    await payload.update({ collection: 'transactions', id: tx.id, data: { paymentIssue } })
    expect(await status(reference)).toEqual({ estado: 'devolvido' })
  })

  test.each(['partially_refunded', 'in_process', 'accredited'])(
    'marcada, com o detalhe %s → segue conferindo',
    async (statusDetail) => {
      const { tx, reference } = await attempt({ status: 'expired', statusDetail })
      await payload.update({
        collection: 'transactions',
        id: tx.id,
        data: { paymentIssue: 'aprovado sem pedido' },
      })
      expect(await status(reference)).toEqual({ estado: 'conferindo' })
    },
  )

  // Defesa: a compra de outra pessoa nunca aparece.
  test('paga com o pedido de outra conta → conferindo, sem nada daquele pedido', async () => {
    const other = await payload.create({
      collection: 'users',
      data: {
        email: `outra-${Date.now()}@exemplo.com.br`,
        password: 'senha-de-teste-123',
        roles: ['customer'],
      },
    })
    const first = await attempt()
    const order = await paid(first)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order } },
      data: { customer: other.id },
    })
    expect(await status(first.reference)).toEqual({ estado: 'conferindo' })
  })

  test('paga, com um pedido sem conta (a dona dele apagou a dela): nada dele aparece', async () => {
    const first = await attempt()
    const order = await paid(first)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: order } },
      data: { customer: null },
    })
    expect(await status(first.reference)).toEqual({ estado: 'conferindo' })
  })

  test('cartão em análise marcado "análise longa" (D-0043) → segue em análise, sem ler o MP', async () => {
    const { tx, reference } = await attempt({ method: 'card', statusDetail: 'in_review' })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'análise longa' },
    })
    expect(await status(reference)).toEqual({ estado: 'em_analise' })
    expect(reads).toEqual([])
  })

  test('a conferência marca o valor diferente: o aviso ao dono na fila e ela é adiantada', async () => {
    await clearPaymentJobs(payload)
    kick.mockClear()
    const { reference, tx, payment } = await attempt({ method: 'card' })
    mp = () => payment({ status: 'approved', status_detail: 'accredited', transaction_amount: 1 })
    clock += 11_000
    expect(await status(reference)).toEqual({ estado: 'conferindo' })
    expect(kick).toHaveBeenCalledTimes(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-diferente', transaction: tx.id, payment: tx.mercadopago!.paymentId },
    ])
  })

  test.each([
    ['cartão recusado', 'aprovado sem pedido', { method: 'card', status: 'failed' }],
    ['Pix pendente', 'valor diferente', {}],
  ] as const)(
    '%s marcado "%s" → conferindo, nunca "recusado" nem um QR para pagar de novo',
    async (_, issue, opts) => {
      const { tx, reference, payment } = await attempt({
        ...opts,
        statusDetail: 'pending_waiting_transfer',
      })
      await payload.update({ collection: 'transactions', id: tx.id, data: { paymentIssue: issue } })
      // Mesmo depois de ler o MP (o Pix pendente com o QR à mostra).
      mp = () => payment(pixShown(new Date(clock + 600_000).toISOString()))
      clock += 11_000
      expect(await status(reference)).toEqual({ estado: 'conferindo' })
    },
  )

  // Itens R$ 100,00 + frete R$ 23,50: o cartão paga tudo; o Pix desconta 5% só dos itens.
  test.each([
    ['cartão', 'card', 12350, 0],
    ['Pix', 'pix', 11850, 500],
  ] as const)(
    'pago traz o nº do pedido e o resumo mínimo, com o frete e o desconto (%s)',
    async (_, method, totalCents, descontoCents) => {
      const a = await attempt({ method })
      const order = await paid(a)
      const { createdAt, code } = await payload.findByID({
        collection: 'orders',
        id: order,
        depth: 0,
      })
      expect(code).toMatch(ORDER_CODE_PATTERN)
      expect(await status(a.reference)).toEqual({
        estado: 'pago',
        pedido: code,
        resumo: {
          // A foto de teste não tem endereço no Cloudinary: sem `foto`; o desenho da categoria
          // não vem, porque o produto não tem categoria (o substituto usa o desenho neutro).
          itens: [{ title: 'Vela de sete dias', quantity: 2, unitCents: 5000 }],
          subtotalCents: 10_000,
          freteCents: 2350,
          descontoCents,
          jurosCents: 0,
          totalCents,
          forma: method,
          servico: 'sedex',
          // Quem recebe (a Entrega gravou "Ana Souza"), não quem comprou (Maria): o resumo da
          // Entrega diz o mesmo (`DeliveryRecap`).
          primeiroNome: 'Ana',
          cidade: 'São Paulo',
          uf: 'SP',
          prazoMin: 2,
          prazoMax: 4,
          chegaAte: saoPauloDayKey(addBusinessDays(new Date(createdAt), 4)),
        },
      })
    },
  )

  test('o desconto do Pix é só dos produtos (regra de `orderTotals`): o frete entra cheio', async () => {
    const a = await attempt()
    await paid(a)
    const { resumo } = fields(await status(a.reference))
    const { totalCents, pixCents } = orderTotals(10_000, 2350)
    expect(resumo).toMatchObject({ freteCents: 2350, descontoCents: totalCents - pixCents })
    // Os itens + o frete − o desconto dão o que foi pago.
    expect(10_000 + resumo!.freteCents - resumo!.descontoCents).toBe(resumo!.totalCents)
  })

  // A loja oferece as parcelas sem juros, mas a cliente pode pagar juros do MP: a Confirmação
  // mostra o que ela pagou, com a linha dos juros, como a tela do pedido (D-0056).
  test('cartão parcelado com juros: o total pago (com os juros) e os juros à parte', async () => {
    const a = await attempt({ method: 'card' })
    const result = await settlePayment(
      await createLocalReq({}, payload),
      a.payment({
        status: 'approved',
        status_detail: 'accredited',
        installments: 6,
        total_paid_amount: 137.9,
      }) as PaymentResponse,
    )
    expect(result).toBe('order-created')
    expect(fields(await status(a.reference)).resumo).toMatchObject({
      freteCents: 2350,
      descontoCents: 0,
      jurosCents: 1440,
      totalCents: 13_790,
      parcelas: 6,
    })
  })

  // Como a tela do pedido: "Cartão de crédito em Nx" só com 2 parcelas ou mais.
  test.each([
    ['cartão à vista', 'card', 1],
    ['Pix', 'pix', undefined],
  ] as const)('%s: sem parcelas no resumo', async (_, method, installments) => {
    const a = await attempt({ method })
    const result = await settlePayment(
      await createLocalReq({}, payload),
      a.payment({
        status: 'approved',
        status_detail: 'accredited',
        ...(installments ? { installments } : {}),
      }) as PaymentResponse,
    )
    expect(result).toBe('order-created')
    expect(fields(await status(a.reference)).resumo).not.toHaveProperty('parcelas')
  })

  test('sem quem recebe gravado: o primeiro nome de quem comprou (o pedido e o Pix pendente)', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    const { delivery } = await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })
    await payload.update({
      collection: 'orders',
      id: orderID,
      data: { delivery: { ...delivery, recipient: null } },
    })
    expect(fields(await status(a.reference)).resumo).toMatchObject({ primeiroNome: 'Maria' })

    const b = await attempt()
    await payload.update({
      collection: 'transactions',
      id: b.tx.id,
      data: { delivery: { ...b.tx.delivery, recipient: '  ' } },
    })
    mp = () => b.payment(pixShown(new Date(b.created + 3_600_000).toISOString()))
    clock = b.created + 11_000
    expect(fields(await status(b.reference)).pix).toMatchObject({ primeiroNome: 'Maria' })
  })

  test('a foto e o desenho da categoria de cada item, pelo produto de agora (como a tela do pedido)', async () => {
    const media = await fakeMedia(payload, 'Vela acesa')
    await payload.db.updateOne({
      collection: 'media',
      where: { id: { equals: media } },
      data: { cloudinaryPublicId: `loja/estado-${stamp}` },
    })
    const category = await payload.create({
      collection: 'categories',
      data: { title: `Velas estado ${stamp}`, slug: `velas-estado-${stamp}`, icon: 'candle' },
      context: { disableRevalidate: true },
    })
    const withPhoto = await payload.create({
      collection: 'products',
      data: {
        title: `Vela com foto ${stamp}`,
        slug: `vela-com-foto-${stamp}`,
        gallery: [{ image: media }],
        categories: [category.id],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 100,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const a = await attempt()
    const orderID = await paid(a)
    const { items } = await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })
    await payload.update({
      collection: 'orders',
      id: orderID,
      data: { items: [...items!, { ...items![0]!, id: undefined, product: withPhoto.id }] },
    })
    expect(fields(await status(a.reference)).resumo?.itens).toEqual([
      { title: 'Vela de sete dias', quantity: 2, unitCents: 5000 },
      {
        title: 'Vela de sete dias',
        quantity: 2,
        unitCents: 5000,
        foto: { publicId: `loja/estado-${stamp}`, alt: 'Vela acesa' },
        icone: 'candle',
      },
    ])
  })

  test('a leitura das fotos falha: o resumo sai sem elas, e o log só com o nome do erro', async () => {
    const a = await attempt()
    await paid(a)
    const find = payload.find.bind(payload)
    const spy = vi
      .spyOn(payload, 'find')
      .mockImplementation(((args: { collection: string }) =>
        args.collection === 'products'
          ? Promise.reject(Object.assign(new Error('fora do ar'), { code: '57P01' }))
          : find(args as never)) as typeof payload.find)
    const log = vi.spyOn(payload.logger, 'error')
    try {
      const { resumo } = fields(await status(a.reference))
      expect(resumo?.itens).toEqual([{ title: 'Vela de sete dias', quantity: 2, unitCents: 5000 }])
      expect(log.mock.calls).toEqual([
        [
          {
            msg: expect.any(String),
            orderID: expect.any(Number),
            errorName: 'Error',
            code: '57P01',
          },
        ],
      ])
    } finally {
      spy.mockRestore()
      log.mockRestore()
    }
  })

  // Um bloco opcional não segura a resposta do pago: a leitura das fotos que não volta a tempo
  // fica de fora, e o log diz qual pedido.
  test('a leitura das fotos não volta → o resumo sai sem elas no prazo, e o aviso no log só com o id do pedido', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    const find = payload.find.bind(payload)
    const spy = vi
      .spyOn(payload, 'find')
      .mockImplementation(((args: { collection: string }) =>
        args.collection === 'products'
          ? new Promise(() => {})
          : find(args as never)) as typeof payload.find)
    const log = vi.spyOn(payload.logger, 'warn')
    try {
      expect(fields(await status(a.reference)).resumo?.itens).toEqual([
        { title: 'Vela de sete dias', quantity: 2, unitCents: 5000 },
      ])
      expect(log.mock.calls).toEqual([[{ msg: expect.any(String), orderID }]])
    } finally {
      spy.mockRestore()
      log.mockRestore()
    }
  })

  // A Confirmação mostra a situação que Meus pedidos mostra (`orderSituation`), não só "pago".
  test.each([
    ['sem estoque', { stockIssue: 'sem estoque — reembolsar' }, 'em_analise'],
    ['pago em dobro', { stockIssue: 'pagamento em dobro — reembolsar' }, 'em_analise'],
    ['devolvido em parte', { paymentIssue: 'estorno parcial' }, 'devolvido_em_parte'],
    ['contestado', { paymentIssue: 'contestado' }, 'contestado'],
    ['com desistência', { withdrawalRequestedAt: '2026-12-20T12:00:00.000Z' }, 'desistencia'],
    ['com alerta de fraude (D-0115)', { fraudAlertAt: '2027-01-02T13:05:00.000Z' }, 'em_analise'],
  ] as const)('pedido %s → pago, com a situação %s e o resumo', async (_, marks, situacao) => {
    const a = await attempt()
    const orderID = await paid(a)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: orderID } },
      data: marks,
    })
    expect(await status(a.reference)).toMatchObject({
      estado: 'pago',
      pedido: await codeOf(orderID),
      situacao,
      resumo: { totalCents: 11850 },
    })
  })

  test('pedido normal → pago, sem situação', async () => {
    const a = await attempt()
    await paid(a)
    expect(fields(await status(a.reference))).not.toHaveProperty('situacao')
  })

  // O carrinho dele foi comprado: a tela tira o comprado do navegador e leva ao pedido, nunca ao
  // Pagamento (que recusaria o carrinho já comprado).
  test('pedido devolvido inteiro → devolvido, com o código do pedido e sem o resumo (a tela "Pagamento devolvido")', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    const order = await payload.update({
      collection: 'orders',
      id: orderID,
      overrideAccess: true,
      data: { paymentIssue: 'estornado' },
      select: { code: true },
    })
    expect(await status(a.reference)).toEqual({ estado: 'devolvido', pedido: order.code })
  })

  test('pedido cancelado → cancelado, com o código do pedido e sem o resumo (a tela "Pagamento cancelado")', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    const order = await payload.update({
      collection: 'orders',
      id: orderID,
      overrideAccess: true,
      data: { status: 'cancelled' },
      select: { code: true },
    })
    expect(await status(a.reference)).toEqual({ estado: 'cancelado', pedido: order.code })
  })

  // O pedido lido no estado da compra: só os campos do resumo e da situação, nunca o CPF nem o
  // resto do contato (nada disso sai do servidor, mas também não é lido à toa).
  test('o pedido é lido só com os campos que o estado usa, e com o acesso escrito', async () => {
    const a = await attempt()
    await paid(a)
    const spy = vi.spyOn(payload, 'findByID')
    try {
      await status(a.reference)
      const orderReads = spy.mock.calls.filter(([args]) => args.collection === 'orders')
      expect(orderReads).toHaveLength(1)
      const [args] = orderReads[0]!
      expect(args.overrideAccess).toBe(true)
      expect(args.select).toBeDefined()
      expect(JSON.stringify(args.select)).not.toMatch(/cpf|phone|email|street|postalCode/)
      expect(args.select).toMatchObject({ contact: { name: true } })
    } finally {
      spy.mockRestore()
    }
  })

  test('pago sem o total do MP gravado, ou igual ao do pedido: sem juros, o total do pedido', async () => {
    const a = await attempt({ method: 'card' })
    await paid(a)
    expect(fields(await status(a.reference)).resumo).toMatchObject({
      jurosCents: 0,
      totalCents: 12350,
    })
  })

  test('o item com variação traz o nome dela gravado na compra (decisão 4 da parte 5)', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    const { items } = await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })
    await payload.update({
      collection: 'orders',
      id: orderID,
      data: { items: items!.map((item) => ({ ...item, variantTitle: 'Cor: Branca' })) },
    })
    const { resumo } = fields(await status(a.reference))
    expect(resumo?.itens).toEqual([
      { title: 'Vela de sete dias', variante: 'Cor: Branca', quantity: 2, unitCents: 5000 },
    ])
  })

  // O resumo que some sempre deixa o aviso: sem ele, ninguém saberia por que a Confirmação
  // mostra só o título.
  test.each([
    ['sem o valor do frete', 'shipping'],
    ['sem a cidade da entrega', 'delivery'],
  ] as const)(
    'pedido %s → pago, sem resumo, e o aviso no log só com o id do pedido',
    async (_, part) => {
      const a = await attempt()
      const orderID = await paid(a)
      const { shipping, delivery } = await payload.findByID({
        collection: 'orders',
        id: orderID,
        depth: 0,
      })
      await payload.update({
        collection: 'orders',
        id: orderID,
        data:
          part === 'shipping'
            ? { shipping: { ...shipping, cents: null } }
            : { delivery: { ...delivery, city: null } },
      })
      const log = vi.spyOn(payload.logger, 'warn')
      try {
        expect(await status(a.reference)).toEqual({
          estado: 'pago',
          pedido: await codeOf(orderID),
        })
        expect(log.mock.calls).toEqual([[{ msg: expect.any(String), orderID }]])
      } finally {
        log.mockRestore()
      }
    },
  )

  // A tentativa paga aponta um pedido que a leitura não trouxe: a tela segue esperando, e o log diz
  // (o dinheiro entrou), uma vez: a tela aberta pergunta a cada poucos segundos.
  test('o pedido da tentativa paga foi apagado do banco → aguardando, e um erro só no log, com o id da tentativa', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    await payload.db.deleteOne({ collection: 'orders', where: { id: { equals: orderID } } })
    const log = vi.spyOn(payload.logger, 'error')
    try {
      expect(await status(a.reference)).toEqual({ estado: 'aguardando' })
      expect(await status(a.reference)).toEqual({ estado: 'aguardando' })
      expect(log.mock.calls).toEqual([[{ msg: expect.any(String), transactionID: a.tx.id }]])
    } finally {
      log.mockRestore()
    }
  })

  test('pedido sem nenhum item → pago, sem resumo, e o aviso no log só com o id do pedido', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    await payload.update({ collection: 'orders', id: orderID, data: { items: [] } })
    const log = vi.spyOn(payload.logger, 'warn')
    try {
      expect(await status(a.reference)).toEqual({
        estado: 'pago',
        pedido: await codeOf(orderID),
      })
      expect(log.mock.calls).toEqual([[{ msg: expect.any(String), orderID }]])
    } finally {
      log.mockRestore()
    }
  })

  test.each([
    ['sem o preço gravado', { unitPrice: null }],
    ['sem o título gravado', { title: null }],
    ['com o título em branco', { title: '  ' }],
  ])(
    'item do pedido %s → pago, sem resumo, e o aviso no log só com o id do pedido',
    async (_, patch) => {
      const a = await attempt()
      const orderID = await paid(a)
      const { items } = await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })
      await payload.update({
        collection: 'orders',
        id: orderID,
        data: { items: items!.map((item) => ({ ...item, ...patch })) },
      })
      const log = vi.spyOn(payload.logger, 'warn')
      try {
        expect(await status(a.reference)).toEqual({
          estado: 'pago',
          pedido: await codeOf(orderID),
        })
        expect(log.mock.calls).toEqual([[{ msg: expect.any(String), orderID }]])
      } finally {
        log.mockRestore()
      }
    },
  )

  test('valor pago maior que os itens + o frete → desconto 0, e o aviso no log só com o id do pedido', async () => {
    const a = await attempt({ method: 'card' })
    const orderID = await paid(a)
    // R$ 0,50 acima de R$ 100,00 + R$ 23,50: a conta daria um desconto negativo.
    await payload.update({ collection: 'orders', id: orderID, data: { amount: 12_400 } })
    const log = vi.spyOn(payload.logger, 'warn')
    try {
      expect(await status(a.reference)).toMatchObject({
        estado: 'pago',
        resumo: { freteCents: 2350, descontoCents: 0, totalCents: 12_400 },
      })
      expect(log.mock.calls).toEqual([[{ msg: expect.any(String), orderID }]])
      const logged = JSON.stringify(log.mock.calls)
      const { contact, delivery } = checkoutData()
      for (const personal of [BUYER_CPF, EMAIL, contact.phone, 'Maria', delivery.street]) {
        expect(logged).not.toContain(personal)
      }
    } finally {
      log.mockRestore()
    }
  })

  test('conta que fecha → nenhum aviso no log', async () => {
    const a = await attempt()
    await paid(a)
    const log = vi.spyOn(payload.logger, 'warn')
    try {
      await status(a.reference)
      expect(log).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  test('"chega até" = dia do pedido em São Paulo + prazo máximo em dias úteis, pulando o feriado', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    // 23:00 de qua., 18/11/2026 em São Paulo (já 19/11 em UTC); 4 dias úteis pulam o
    // 20/11 (Consciência Negra, sexta) e o fim de semana: 19, 23, 24 e 25/11. Contado do
    // dia em UTC, ou sem o feriado, daria outro dia.
    await payload.update({
      collection: 'orders',
      id: orderID,
      data: { createdAt: '2026-11-19T02:00:00.000Z' },
    })
    expect(await status(a.reference)).toMatchObject({
      estado: 'pago',
      resumo: { prazoMax: 4, chegaAte: '2026-11-25' },
    })
  })

  test('nada pessoal na resposta: sem CPF, e-mail, telefone, rua, CEP nem sobrenome', async () => {
    const a = await attempt()
    const orderID = await paid(a)
    // O pedido guarda o CPF do comprador (só o admin lê): a resposta não pode trazê-lo.
    const order = await payload.findByID({ collection: 'orders', id: orderID, depth: 0 })
    expect(order.contact?.cpf).toBe(BUYER_CPF)
    const pago = JSON.stringify(await status(a.reference))
    const b = await attempt()
    mp = () => b.payment(pixShown(new Date(b.created + 3_600_000).toISOString()))
    clock = b.created + 11_000
    const aguardando = JSON.stringify(await status(b.reference))
    expect(aguardando).toContain('copia-e-cola')
    const { contact, delivery } = checkoutData()
    for (const json of [pago, aguardando]) {
      for (const personal of [
        BUYER_CPF,
        EMAIL,
        contact.phone,
        'da Silva',
        delivery.street,
        delivery.postalCode,
        delivery.district,
        delivery.complement!,
        delivery.recipient!,
        delivery.reference!,
      ]) {
        expect(json).not.toContain(personal)
      }
      expect(json).not.toMatch(/@|\d{11}/)
    }
  })
})

describe('pendente sem notícia há mais de 10 s: lê o MP e aplica como o webhook', () => {
  test.each([
    [
      'cartão aprovado → pedido criado agora, pago',
      'card',
      { status: 'approved', status_detail: 'accredited' },
      'pago',
    ],
    [
      'cartão em análise recusado depois → recusado',
      'card',
      { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
      'recusado',
    ],
    [
      'Pix vencido no MP → expirado',
      'pix',
      { status: 'cancelled', status_detail: 'expired' },
      'expirado',
    ],
  ] as const)('%s', async (_, method, change, estado) => {
    const a = await attempt({ method, statusDetail: 'pending_review_manual' })
    mp = () => a.payment(change)
    clock = a.created + 11_000
    const result = await status(a.reference)
    expect(result).toMatchObject({ estado })
    expect(result).not.toHaveProperty('statusDetail')
    expect(reads).toEqual([a.paymentId])
    if (estado === 'pago') {
      const tx = await payload.findByID({ collection: 'transactions', id: a.tx.id, depth: 0 })
      expect(tx.status).toBe('succeeded')
      expect(fields(result).pedido).toBe(await codeOf(tx.order as number))
    }
  })

  test('histórico: a mudança aplicada pela consulta entra com a origem `estado` (P-1130)', async () => {
    const a = await attempt({ method: 'card', statusDetail: 'pending_review_manual' })
    mp = () => a.payment({ status: 'rejected', status_detail: 'cc_rejected_other_reason' })
    clock = a.created + 11_000
    await status(a.reference)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: a.tx.id } },
    })
    expect(docs.at(-1)).toMatchObject({
      source: 'estado',
      status: 'failed',
      mpStatus: 'rejected',
      statusDetail: 'cc_rejected_other_reason',
      paymentId: a.paymentId,
    })
  })

  test('Pix pendente no MP → aguardando com o QR e a validade', async () => {
    const a = await attempt()
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    mp = () => a.payment(pixShown(expiresAt))
    clock = a.created + 11_000
    // Com o valor do Pix e só o primeiro nome de quem recebe e a cidade/UF da entrega (decisão B
    // do dono, 07/12/2026: a Confirmação mostra o Pix; nada mais do cliente).
    expect(await status(a.reference)).toEqual({
      estado: 'aguardando',
      pix: {
        qrCode: 'copia-e-cola',
        qrCodeBase64: 'aW1n',
        expiresAt,
        totalCents: 11850,
        primeiroNome: 'Ana',
        cidade: 'São Paulo',
        uf: 'SP',
      },
    })
  })

  /** A order criada sem código ainda, como a tradução a entrega (P-1106). */
  const GENERATING = {
    status: 'in_process',
    status_detail: 'in_process',
    awaiting_code: true,
    payment_method_id: undefined,
  } as const

  test('Pix criado sem código (gravado "in_process") antes da 1ª leitura → gerando, sem QR (P-1106)', async () => {
    const a = await attempt({ statusDetail: 'in_process' })
    expect(await status(a.reference)).toEqual({ estado: 'gerando' })
    expect(reads).toEqual([])
  })

  test('Pix ainda sendo gerado na leitura do MP → gerando; com o código pronto → aguardando com o QR, e o detalhe gravado', async () => {
    const a = await attempt({ statusDetail: 'in_process' })
    mp = () => a.payment(GENERATING)
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'gerando' })
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    mp = () => a.payment(pixShown(expiresAt))
    clock = a.created + 22_000
    expect(await status(a.reference)).toMatchObject({
      estado: 'aguardando',
      pix: { qrCode: 'copia-e-cola', expiresAt, totalCents: 11850 },
    })
    const tx = await payload.findByID({ collection: 'transactions', id: a.tx.id, depth: 0 })
    expect(tx.mercadopago?.statusDetail).toBe('pending_waiting_transfer')
  })

  // A4: situação incerta conta como ainda cobrando; a tela vai à Confirmação, que tem os textos.
  test('Pix gravado "in_process" que o MP lê em análise (não sendo gerado) → em análise, nunca gerando nem aguardando', async () => {
    const a = await attempt({ statusDetail: 'in_process' })
    mp = () => a.payment({ status: 'in_process', status_detail: 'in_review' })
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'em_analise' })
  })

  test('Pix com o código que o MP lê em análise → em análise, sem o código', async () => {
    const a = await attempt()
    mp = () => a.payment({ status: 'in_process', status_detail: 'in_review' })
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'em_analise' })
  })

  test('Pix numa situação do MP que a loja não conhece → conferindo, sem o código', async () => {
    const a = await attempt()
    mp = () => a.payment({ status: 'novo_status', status_detail: 'novo' })
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'conferindo' })
  })

  // P-2487 (1): a order do Pix pode vir sem o meio (P-1106); vale o gravado na tentativa.
  test.each([
    ['numa situação que a loja não conhece', 'conferindo', { status: 'novo_status' }],
    ['em análise', 'em_analise', { status: 'in_process', status_detail: 'in_review' }],
  ] as const)(
    'Pix lido sem o meio, %s → %s pelo meio gravado, nunca "aguardando"',
    async (_, estado, change) => {
      const a = await attempt()
      mp = () => a.payment({ ...change, payment_method_id: undefined })
      clock = a.created + 11_000
      expect(await status(a.reference)).toEqual({ estado })
    },
  )

  test('o código chega com o carrinho já comprado por outra tentativa → nenhum QR (ninguém paga duas vezes)', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const a = await attempt({ statusDetail: 'in_process', cart: cart.id })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    mp = () => a.payment(pixShown(new Date(a.created + 3_600_000).toISOString()))
    clock = a.created + 11_000
    const result = await status(a.reference)
    expect(result).not.toHaveProperty('pix')
    // "Estamos conferindo… Não pague de novo.": a fila cancela este Pix (vira "cancelado").
    expect(result).toEqual({ estado: 'conferindo' })
  })

  test('outra tentativa do carrinho aprovada sem pedido → nenhum QR; reembolsada inteira → o QR de volta', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const held = await attempt({ status: 'expired', cart: cart.id })
    const settle = async (change: Partial<PaymentResponse>) =>
      settlePayment(await createLocalReq({}, payload), held.payment(change) as PaymentResponse)
    // Já lida reembolsada antes de voltar a aprovada: a marca vale mais que o detalhe velho.
    await settle({ status: 'refunded', status_detail: 'refunded' })
    await settle({ status: 'approved', status_detail: 'accredited' })
    const a = await attempt({ cart: cart.id })
    mp = () => a.payment(pixShown(new Date(a.created + 3_600_000).toISOString()))
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'conferindo' })
    await settle({ status: 'refunded', status_detail: 'refunded' })
    expect(await status(a.reference)).toHaveProperty('pix')
  })

  test('outra tentativa marcada e contestada pela cliente → o QR aparece; a loja ganha e ela volta a aprovada → some de novo', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const held = await attempt({ status: 'expired', cart: cart.id })
    const settle = async (change: Partial<PaymentResponse>) =>
      settlePayment(await createLocalReq({}, payload), held.payment(change) as PaymentResponse)
    await settle({ status: 'approved', status_detail: 'accredited' })
    await settle({ status: 'charged_back', status_detail: 'in_process' })
    const a = await attempt({ cart: cart.id })
    mp = () => a.payment(pixShown(new Date(a.created + 3_600_000).toISOString()))
    clock = a.created + 11_000
    expect(await status(a.reference)).toHaveProperty('pix')
    await settle({ status: 'approved', status_detail: 'accredited' })
    expect(await status(a.reference)).toEqual({ estado: 'conferindo' })
  })

  test('Pix pendente de uma tentativa sem entrega gravada (anterior ao checkout) → o QR com o valor, sem nome nem cidade', async () => {
    const a = await attempt()
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: a.tx.id } },
      data: { delivery: { city: null, state: null }, contact: { name: null } },
    })
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    mp = () => a.payment(pixShown(expiresAt))
    clock = a.created + 11_000
    expect(fields(await status(a.reference)).pix).toEqual({
      qrCode: 'copia-e-cola',
      qrCodeBase64: 'aW1n',
      expiresAt,
      totalCents: 11850,
    })
  })

  // Decisão 4 do dono (07/12/2026): a Confirmação mostra o QR do `aguardando`. Um Pix novo do
  // mesmo carrinho cancela este (`cancelPix` → `settlePayment`): o QR lido há pouco, ainda na
  // janela de 10 s, nunca volta com a tentativa cancelada.
  test('Pix com o QR lido há pouco e cancelado por um Pix novo → cancelado, sem o QR', async () => {
    const a = await attempt()
    mp = () => a.payment(pixShown(new Date(a.created + 3_600_000).toISOString()))
    clock = a.created + 11_000
    expect(await status(a.reference)).toMatchObject({
      estado: 'aguardando',
      pix: expect.anything(),
    })
    await settlePayment(
      await createLocalReq({}, payload),
      a.payment({ status: 'cancelled', status_detail: 'by_collector' }) as PaymentResponse,
    )
    clock += 3_000
    const after = await status(a.reference)
    expect(after).toMatchObject({ estado: 'cancelado' })
    expect(after).not.toHaveProperty('pix')
  })

  test('Pix pendente de uma tentativa sem o valor gravado → aguardando, sem o QR (nunca um Pix sem dizer quanto cobra)', async () => {
    const a = await attempt()
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: a.tx.id } },
      data: { amount: null },
    })
    mp = () => a.payment(pixShown(new Date(a.created + 3_600_000).toISOString()))
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'aguardando' })
  })

  test('Pix vencido que o MP ainda tem como pendente → expirado, sem o QR', async () => {
    const a = await attempt()
    mp = () => a.payment(pixShown(new Date(a.created - 60 * 60_000).toISOString()))
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'expirado' })
  })

  test('pagamento do MP de outra tentativa → não aplica nem mostra o QR dele: "não sei", nunca "aguardando"', async () => {
    const a = await attempt()
    mp = () =>
      a.payment({
        ...pixShown(new Date(a.created + 3_600_000).toISOString()),
        external_reference: crypto.randomUUID(),
      })
    clock = a.created + 11_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
  })

  test('throttle de 10 s no getPayment: no máximo 1 leitura por referência a cada 10 s', async () => {
    const a = await attempt()
    const b = await attempt()
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    mp = (id) => (id === a.paymentId ? a : b).payment(pixShown(expiresAt))
    const at = async (ms: number, x = a) => {
      clock = x.created + ms
      return status(x.reference)
    }
    // Recém-criada: espera o webhook.
    await at(10_000)
    expect(reads).toEqual([])
    expect(await at(10_001)).toMatchObject({ pix: { expiresAt } })
    expect(reads).toEqual([a.paymentId])
    // Dentro dos 10 s da última leitura: o QR da última leitura, sem ler de novo.
    expect(await at(20_000)).toMatchObject({ estado: 'aguardando', pix: { expiresAt } })
    expect(reads).toEqual([a.paymentId])
    // Outra referência tem a sua própria janela.
    await at(20_000, b)
    expect(reads).toEqual([a.paymentId, b.paymentId])
    await at(20_001)
    expect(reads).toEqual([a.paymentId, b.paymentId, a.paymentId])
  })

  // P-2487 (1): "aguardando" é o Pix que o MP leu pendente. A leitura que falhou não diz nada, e o
  // "aguardando" no fim da folga viraria "venceu" na tela de quem pagou no último minuto.
  test('MP fora do ar, Pix pendente → "não sei" (nunca "aguardando"), e a próxima leitura só depois de 10 s', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    mp = () => {
      throw new Error('fetch failed')
    }
    clock = a.created + 11_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    clock += 5_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    expect(reads).toEqual([a.paymentId])
  })

  // A leitura pode levar até 21 s (`READ_BUDGET_MS`): a consulta que chega com ela no ar (a última da
  // folga, outra aba) também não sabe nada.
  test('leitura do MP ainda no ar → "não sei" para as outras consultas, também depois de 10 s, sem 2ª leitura; ela falha → "não sei"', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    let fail: (error: Error) => void = () => {}
    mp = () =>
      new Promise((_, reject) => {
        fail = reject
      })
    clock = a.created + 11_000
    const first = status(a.reference)
    await vi.waitFor(() => expect(reads).toEqual([a.paymentId]))
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    clock += 11_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    expect(reads).toEqual([a.paymentId])
    fail(new Error('fetch failed'))
    expect(await first).toBe(MP_UNANSWERED)
  })

  test('leitura do MP presa além do teto da rota (120 s) → solta: a consulta seguinte lê de novo', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    mp = () => (reads.length === 1 ? new Promise(() => {}) : a.payment(pixShown(expiresAt)))
    clock = a.created + 11_000
    void status(a.reference)
    await vi.waitFor(() => expect(reads).toEqual([a.paymentId]))
    clock += 119_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    clock += 1_000
    expect(await status(a.reference)).toMatchObject({ estado: 'aguardando', pix: { expiresAt } })
    expect(reads).toEqual([a.paymentId, a.paymentId])
  })

  test('leitura do MP no ar responde o "não sei" às outras e, ao chegar, o Pix lido; a próxima consulta já vê o QR', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    let arrive: () => void = () => {}
    mp = () =>
      new Promise((resolve) => {
        arrive = () => resolve(a.payment(pixShown(expiresAt)))
      })
    clock = a.created + 11_000
    const first = status(a.reference)
    await vi.waitFor(() => expect(reads).toEqual([a.paymentId]))
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    arrive()
    const pix = { estado: 'aguardando', pix: { qrCode: 'copia-e-cola', expiresAt } }
    expect(await first).toMatchObject(pix)
    expect(await status(a.reference)).toMatchObject(pix)
    expect(reads).toEqual([a.paymentId])
  })

  test('MP fora do ar e o Pix da tela vencido, na folga → "não sei"; o MP volta com ele pago → pago', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    mp = () => {
      throw new Error('fetch failed')
    }
    clock = a.created + 3_600_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
    mp = () => a.payment({ status: 'approved', status_detail: 'accredited' })
    clock += 11_000
    expect(await status(a.reference)).toMatchObject({ estado: 'pago' })
  })

  test('Pix gravado "in_process" (criado sem código) e o MP fora do ar → "não sei", nunca "gerando"', async () => {
    const a = await attempt({ statusDetail: 'in_process' })
    mp = () => {
      throw new Error('fetch failed')
    }
    clock = a.created + 11_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
  })

  test('Pix achado pela referência, com o id gravado, e a leitura falha depois → "não sei" até a próxima, nunca "aguardando"', async () => {
    const a = await attempt({ paymentId: null })
    const expiresAt = new Date(a.created + 3_600_000).toISOString()
    found = () => [{ id: a.paymentId, status: 'pending' }]
    mp = () => a.payment(pixShown(expiresAt))
    // A releitura da tentativa, depois de aplicar o achado (o id já gravado), falha uma vez.
    const find = payload.find.bind(payload)
    let attempts = 0
    const spy = vi.spyOn(payload, 'find').mockImplementation(((
      args: Parameters<typeof find>[0],
    ) => {
      const where = args.where as { and?: Record<string, unknown>[] } | undefined
      if (where?.and?.[0]?.['mercadopago.reference'] && where.and[1]?.customer) {
        if (++attempts === 2) return Promise.reject(new Error('banco indisponível'))
      }
      return find(args)
    }) as typeof payload.find)
    const log = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    clock = a.created + 11_000
    try {
      expect(await status(a.reference)).toBe(MP_UNANSWERED)
      expect(attempts).toBe(3)
    } finally {
      spy.mockRestore()
      log.mockRestore()
    }
    expect(
      (await payload.findByID({ collection: 'transactions', id: a.tx.id, depth: 0 })).mercadopago
        ?.paymentId,
    ).toBe(a.paymentId)
    clock += 5_000
    expect(await status(a.reference)).toBe(MP_UNANSWERED)
  })

  test('MP fora do ar, cartão já enviado → o estado do banco (o "não sei" é só do Pix)', async () => {
    const a = await attempt({ method: 'card', statusDetail: 'pending_contingency' })
    mp = () => {
      throw new Error('fetch failed')
    }
    clock = a.created + 11_000
    expect(await status(a.reference)).toEqual({ estado: 'em_analise' })
    expect(reads).toEqual([a.paymentId])
  })

  test('GET com o MP fora do ar e o Pix pendente → 503 sem cache, sem nada da compra, e só o log da leitura', async () => {
    const a = await attempt({ statusDetail: 'pending_waiting_transfer' })
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: a.tx.id } },
      data: { createdAt: new Date(Date.now() - 60_000).toISOString() },
    })
    mp = () => {
      throw new Error('fetch failed')
    }
    const routeLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    const log = vi.spyOn(payload.logger, 'error')
    try {
      const res = await get(`?ref=${a.reference}`)
      expect(res.status).toBe(503)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.text()).toBe('')
      expect(routeLog).not.toHaveBeenCalled()
      expect(log.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
        'Estado da compra: falha ao ler o pagamento no Mercado Pago',
      ])
    } finally {
      routeLog.mockRestore()
      log.mockRestore()
    }
  })

  test('o MP respondeu e a loja falhou ao aplicar o pagamento: o log não diz que a leitura falhou, e a leitura seguinte aplica', async () => {
    const a = await attempt()
    mp = () => a.payment({ status: 'approved', status_detail: 'accredited' })
    const updateOne = payload.db.updateOne.bind(payload.db)
    // A tomada da tentativa (pending → processing) falha uma vez.
    const db = vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if ((args.data as { status?: string }).status === 'processing') {
        throw Object.assign(new Error(`Failed query\nparams: ${EMAIL}`), {
          cause: { code: '57014' },
        })
      }
      return updateOne(args)
    })
    const log = vi.spyOn(payload.logger, 'error')
    clock = a.created + 11_000
    try {
      // O que foi lido não chegou ao banco: "não sei", nunca "aguardando".
      expect(await status(a.reference)).toBe(MP_UNANSWERED)
      expect(log.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Pagamento aprovado: falha ao criar o pedido',
          transactionID: a.tx.id,
          paymentId: a.paymentId,
          stage: 'tomada',
          errorName: 'Error',
          code: '57014',
        },
        {
          msg: 'Estado da compra: falha ao aplicar o pagamento lido no Mercado Pago',
          transactionID: a.tx.id,
          errorName: 'Error',
          code: '57014',
        },
      ])
    } finally {
      db.mockRestore()
      log.mockRestore()
    }
    clock = a.created + 22_000
    expect(await status(a.reference)).toMatchObject({ estado: 'pago' })
  })

  test('falha ao ler o MP: o log leva o id da transação, o nome e o código do erro, sem a mensagem', async () => {
    const a = await attempt()
    mp = () => {
      throw Object.assign(new Error(`fetch failed: ${EMAIL}`), { cause: { code: 'ECONNRESET' } })
    }
    const log = vi.spyOn(payload.logger, 'error')
    clock = a.created + 11_000
    try {
      await status(a.reference)
      expect(log.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Estado da compra: falha ao ler o pagamento no Mercado Pago',
          transactionID: a.tx.id,
          errorName: 'Error',
          code: 'ECONNRESET',
        },
      ])
    } finally {
      log.mockRestore()
    }
  })
})

describe('pendente sem `paymentId` há mais de 10 s: busca o pagamento no MP pela referência', () => {
  /** Tentativa de cartão sem resposta do MP, e o que a busca pela referência dela acha. */
  async function unanswered(change?: Partial<PaymentResponse>) {
    const a = await attempt({ method: 'card', paymentId: null })
    found = () => (change ? [{ id: a.paymentId, status: change.status }] : [])
    mp = () => a.payment(change)
    const at = (ms: number) => {
      clock = a.created + ms
      return status(a.reference)
    }
    const tx = () => payload.findByID({ collection: 'transactions', id: a.tx.id, depth: 0 })
    return { ...a, at, tx }
  }

  test('a contestação de outro pagamento da compra achada pela busca: o aviso ao dono e a fila adiantada (P-2096)', async () => {
    const a = await attempt({ method: 'card', paymentId: null })
    // Já marcada pelo valor diferente: a leitura de agora só acha a contestação do outro.
    await payload.update({
      collection: 'transactions',
      id: a.tx.id,
      data: { paymentIssue: 'valor diferente' },
    })
    await clearPaymentJobs(payload)
    kick.mockClear()
    const wrong = `${a.paymentId}1`
    const disputed = `${a.paymentId}2`
    const list: Record<string, Partial<PaymentResponse>> = {
      [wrong]: a.payment({
        id: wrong,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 1,
      }),
      [disputed]: a.payment({
        id: disputed,
        status: 'charged_back',
        status_detail: 'in_process',
        transaction_amount: 2,
      }),
    }
    found = () => Object.values(list).map((p) => ({ id: p.id!, status: p.status! }))
    mp = (id) => list[id]!
    clock = a.created + 11_000
    await status(a.reference)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'contestacao-outro-pagamento', transaction: a.tx.id, payment: disputed, paid: 200 },
    ])
    expect(kick).toHaveBeenCalledTimes(1)
  })

  test.each([
    [
      'aprovado → aplicado, pedido criado agora, pago',
      { status: 'approved', status_detail: 'accredited' },
      { estado: 'pago' },
      'succeeded',
    ],
    [
      'recusado → recusado',
      { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
      { estado: 'recusado', recusa: 'banco' },
      'failed',
    ],
    [
      'em análise → em análise',
      { status: 'in_process', status_detail: 'pending_review_manual' },
      { estado: 'em_analise' },
      'pending',
    ],
  ] as const)('a busca acha o cartão %s', async (_, change, expected, txStatus) => {
    const a = await unanswered(change)
    const result = await a.at(11_000)
    expect(result).toMatchObject(expected)
    expect(searches).toEqual([a.reference])
    // A busca olha em volta da data da tentativa.
    expect(searchDates).toEqual([(await a.tx()).createdAt])
    expect(reads).toEqual([a.paymentId])
    // Aplicado como o webhook: a transação ganha o `paymentId`, o detalhe e o status do pagamento.
    const tx = await a.tx()
    expect(tx).toMatchObject({
      status: txStatus,
      mercadopago: { paymentId: a.paymentId, statusDetail: change.status_detail },
    })
    if (txStatus === 'succeeded') {
      expect(fields(result).pedido).toMatch(ORDER_CODE_PATTERN)
      expect(fields(result).pedido).toBe(await codeOf(tx.order as number))
    }
  })

  const APPROVED = { status: 'approved', status_detail: 'accredited' } as const
  const REJECTED = { status: 'rejected', status_detail: 'cc_rejected_other_reason' } as const

  test('a busca acha um recusado antes do aprovado → o aprovado é aplicado primeiro: pedido criado, pago', async () => {
    const a = await unanswered()
    const rejectedId = String(Number(a.paymentId) + 1)
    found = () => [
      { id: rejectedId, status: 'rejected' },
      { id: a.paymentId, status: 'approved' },
    ]
    // Os dois com a referência e o valor da tentativa: o 1º aplicado fica com ela.
    mp = (id) =>
      id === a.paymentId
        ? a.payment(APPROVED)
        : a.payment({
            id: rejectedId,
            status: 'rejected',
            status_detail: 'cc_rejected_other_reason',
          })
    const result = await a.at(11_000)
    expect(result).toMatchObject({ estado: 'pago' })
    expect(reads).toEqual([a.paymentId, rejectedId])
    const tx = await a.tx()
    expect(tx).toMatchObject({ status: 'succeeded', mercadopago: { paymentId: a.paymentId } })
    expect(fields(result).pedido).toBe(await codeOf(tx.order as number))
  })

  test.each([
    ['em análise', { status: 'in_process', status_detail: 'pending_review_manual' }],
    ['autorizado', { status: 'authorized', status_detail: 'pending_capture' }],
    // O cliente ainda pode pagar o QR: conta como "ainda pode cobrar".
    [
      'Pix pendente',
      { status: 'pending', status_detail: 'pending_waiting_transfer', payment_method_id: 'pix' },
    ],
    ['de status desconhecido', { status: 'novo_status', status_detail: 'novo_detalhe' }],
  ] as const)(
    'a busca acha um recusado antes de um pagamento %s → o que ainda pode cobrar é aplicado primeiro e fica com a tentativa; aprovado depois, o webhook cria o pedido',
    async (_, change) => {
      const a = await unanswered()
      const rejectedId = String(Number(a.paymentId) + 1)
      found = () => [
        { id: rejectedId, status: 'rejected' },
        { id: a.paymentId, status: change.status },
      ]
      // Os dois com a referência e o valor da tentativa: o 1º aplicado fica com ela.
      mp = (id) =>
        id === a.paymentId ? a.payment(change) : a.payment({ id: rejectedId, ...REJECTED })
      await a.at(11_000)
      expect(reads).toEqual([a.paymentId, rejectedId])
      expect(await a.tx()).toMatchObject({
        status: 'pending',
        mercadopago: { paymentId: a.paymentId, statusDetail: change.status_detail },
      })

      // O MP aprova depois: o webhook acha a tentativa pelo `paymentId` e cria o pedido.
      const settled = await settlePayment(
        await createLocalReq({}, payload),
        a.payment({ ...change, ...APPROVED }) as PaymentResponse,
      )
      expect(settled).toBe('order-created')
      expect((await a.tx()).status).toBe('succeeded')
    },
  )

  test('a busca acha um cancelado, um em análise e um aprovado → lidos por estado de cobrança: o aprovado, o que ainda pode cobrar e, por último, o que não cobra', async () => {
    const a = await unanswered()
    const cancelledId = String(Number(a.paymentId) + 1)
    const reviewId = String(Number(a.paymentId) + 2)
    found = () => [
      { id: cancelledId, status: 'cancelled' },
      { id: reviewId, status: 'in_process' },
      { id: a.paymentId, status: 'approved' },
    ]
    mp = (id) => {
      if (id === a.paymentId) return a.payment(APPROVED)
      return id === reviewId
        ? a.payment({ id: reviewId, status: 'in_process' })
        : a.payment({ id: cancelledId, status: 'cancelled', status_detail: 'by_collector' })
    }
    expect(await a.at(11_000)).toMatchObject({ estado: 'pago' })
    expect(reads).toEqual([a.paymentId, reviewId, cancelledId])
  })

  test('um aprovado achado falha na leitura → vai ao log (só ids, nome e código do erro) e os outros aprovados achados são aplicados', async () => {
    const a = await unanswered()
    const brokenId = String(Number(a.paymentId) + 1)
    found = () => [
      { id: brokenId, status: 'approved' },
      { id: a.paymentId, status: 'approved' },
    ]
    mp = (id) => {
      if (id === brokenId) {
        throw Object.assign(new Error(`fetch failed: ${EMAIL}`), { cause: { code: 'ECONNRESET' } })
      }
      return a.payment(APPROVED)
    }
    const log = vi.spyOn(payload.logger, 'error')
    try {
      const result = await a.at(11_000)
      expect(result).toMatchObject({ estado: 'pago' })
      expect(reads).toEqual([brokenId, a.paymentId])
      expect(log.mock.calls.map(([entry]) => entry)).toEqual([
        {
          msg: 'Estado da compra: falha ao aplicar o pagamento achado pela referência',
          transactionID: (await a.tx()).id,
          paymentId: brokenId,
          errorName: 'Error',
          code: 'ECONNRESET',
        },
      ])
    } finally {
      log.mockRestore()
    }
  })

  test.each([
    ['um aprovado', APPROVED],
    ['um pagamento em análise', { status: 'in_process', status_detail: 'pending_review_manual' }],
  ] as const)(
    '%s achado falha na leitura → o recusado achado depois não é lido nem aplicado: a tentativa segue pendente e sem `paymentId`, e a consulta seguinte tenta de novo',
    async (_, change) => {
      const a = await unanswered()
      const rejectedId = String(Number(a.paymentId) + 1)
      const rejected = { id: rejectedId, status: 'rejected' }
      const failing = { id: a.paymentId, status: change.status }
      // O recusado vem antes na busca e vai para o fim: só o que não cobra fica depois da falha.
      found = () => [rejected, failing]
      // Os dois com a referência e o valor da tentativa: o recusado, aplicado, ficaria com ela.
      let down = true
      mp = (id) => {
        if (id === rejectedId) return a.payment({ id: rejectedId, ...REJECTED })
        if (down) throw new Error('fetch failed')
        return a.payment(change)
      }
      expect(await a.at(11_000)).toEqual({ estado: 'aguardando' })
      expect(reads).toEqual([a.paymentId])
      const tx = await a.tx()
      expect(tx.status).toBe('pending')
      expect(tx.mercadopago?.paymentId ?? null).toBeNull()

      // O MP volta: o pagamento que tinha falhado é aplicado e fica com a tentativa.
      down = false
      reads = []
      await a.at(22_000)
      expect(reads[0]).toBe(a.paymentId)
      expect((await a.tx()).mercadopago?.paymentId).toBe(a.paymentId)
    },
  )

  test('cartão aprovado achado e a criação do pedido falha → o `paymentId` fica gravado com o detalhe do status: "aguardando", nunca "em análise"; a leitura seguinte cria o pedido', async () => {
    const a = await unanswered(APPROVED)
    const updateOne = payload.db.updateOne.bind(payload.db)
    // A liquidação (pending → processing) falha uma vez, depois de o `paymentId` ser gravado.
    const db = vi.spyOn(payload.db, 'updateOne').mockImplementation(async (args) => {
      if ((args.data as { status?: string }).status === 'processing') {
        throw new Error('banco indisponível')
      }
      return updateOne(args)
    })
    const log = vi.spyOn(payload.logger, 'error')
    try {
      const waiting = { estado: 'aguardando' }
      expect(await a.at(11_000)).toEqual(waiting)
      // Dentro dos 10 s da leitura: o estado vem só do banco.
      expect(await a.at(12_000)).toEqual(waiting)
      expect(await a.tx()).toMatchObject({
        status: 'pending',
        mercadopago: { paymentId: a.paymentId, statusDetail: 'accredited' },
      })
      // A liquidação diz a causa e a etapa; o estado da compra, que o achado não foi aplicado.
      expect(log.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
        'Pagamento aprovado: falha ao criar o pedido',
        'Estado da compra: falha ao aplicar o pagamento achado pela referência',
      ])
    } finally {
      db.mockRestore()
      log.mockRestore()
    }
    expect(await a.at(22_000)).toMatchObject({ estado: 'pago' })
  })

  test('nada achado → aguardando, sem ler pagamento nem mexer na transação', async () => {
    const a = await unanswered()
    expect(await a.at(11_000)).toEqual({ estado: 'aguardando' })
    expect(searches).toEqual([a.reference])
    expect(reads).toEqual([])
    const tx = await a.tx()
    expect(tx.status).toBe('pending')
    expect(tx.mercadopago?.paymentId ?? null).toBeNull()
  })

  // Decisão do dono (07/12/2026): a tela não fica esperando para sempre uma tentativa que o
  // MP nunca recebeu. Passada a espera do servidor (a mesma do novo pagamento,
  // `PREVIOUS_ATTEMPT_GRACE_MS`), a busca vazia fecha a tentativa como não cobrada, com o
  // mesmo alerta no log (só o id da transação).
  // Decisão do dono (07/12/2026): não é recusa (é suposição): estado e código próprios.
  test('nada achado depois da espera do servidor (2 min, no limite exato) → a tentativa fecha sem cobrança com o motivo próprio (nunca "recusado"), e o alerta no log', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const a = await unanswered()
    expect(await a.at(PREVIOUS_ATTEMPT_GRACE_MS - 1)).toEqual({ estado: 'aguardando' })
    expect((await a.tx()).status).toBe('pending')
    expect(error).not.toHaveBeenCalled()

    clock = a.created + PREVIOUS_ATTEMPT_GRACE_MS + 10_000
    // o código interno fica no banco e no log; a resposta pública leva só o estado
    expect(await status(a.reference)).toEqual({ estado: 'sem_cobranca' })
    expect(await a.tx()).toMatchObject({
      status: 'failed',
      mercadopago: { statusDetail: NOT_FOUND_IN_MP, reference: a.reference },
    })
    expect(reads).toEqual([])
    // o mesmo alerta do novo pagamento (um alerta só para vigiar), com o caminho que fechou
    expect(error).toHaveBeenCalledWith({
      msg: 'Tentativa anterior fechada sem cobrança: a busca no Mercado Pago voltou vazia',
      transactionID: (await a.tx()).id,
      via: 'estado da compra',
    })
    error.mockRestore()
  })

  test('a recusa de verdade continua "recusado" (o motivo próprio é só do fechamento)', async () => {
    const a = await unanswered({ status: 'rejected', status_detail: 'rejected_by_issuer' })
    clock = a.created + PREVIOUS_ATTEMPT_GRACE_MS + 10_000
    expect(await status(a.reference)).toMatchObject({ estado: 'recusado' })
  })

  // A corrida: o webhook grava o id do pagamento (ou tira a tentativa de `pending`) entre a
  // leitura da tentativa e o fechamento. O fechamento perde a troca: nada muda, nenhum alerta.
  test.each([
    // Id novo a cada rodada: o id do pagamento é único no banco (P-1123).
    ['o id do pagamento', { mercadopago: { paymentId: `ORD-DO-WEBHOOK-${Date.now()}` } }],
    ['o status (`processing`)', { status: 'processing' as const }],
  ])(
    'o webhook grava %s durante a busca: a tentativa não fecha e o alerta não sai',
    async (_, change) => {
      const error = vi.spyOn(payload.logger, 'error')
      const a = await unanswered()
      const id = (await a.tx()).id
      found = (() =>
        payload.db
          .updateOne({ collection: 'transactions', where: { id: { equals: id } }, data: change })
          .then(() => [])) as unknown as typeof found
      clock = a.created + PREVIOUS_ATTEMPT_GRACE_MS + 10_000
      await status(a.reference)
      expect((await a.tx()).status).not.toBe('failed')
      expect((await a.tx()).mercadopago?.statusDetail ?? null).toBeNull()
      expect(
        error.mock.calls.filter(([arg]) =>
          String((arg as { msg?: string }).msg).includes('fechada sem cobrança'),
        ),
      ).toEqual([])
      error.mockRestore()
    },
  )

  test('busca que falha depois da espera do servidor → não fecha nada (na dúvida, não conclui)', async () => {
    const a = await unanswered()
    found = () => {
      throw new Error('MP fora')
    }
    clock = a.created + PREVIOUS_ATTEMPT_GRACE_MS + 10_001
    expect(await status(a.reference)).toEqual({ estado: 'aguardando' })
    expect((await a.tx()).status).toBe('pending')
  })

  test('busca que acha um pagamento que ainda pode cobrar, depois da espera → não fecha', async () => {
    const a = await unanswered({ status: 'in_process', status_detail: 'pending_review_manual' })
    clock = a.created + PREVIOUS_ATTEMPT_GRACE_MS + 10_001
    expect(await status(a.reference)).toMatchObject({ estado: 'em_analise' })
    expect((await a.tx()).status).toBe('pending')
  })

  test('throttle de 10 s na busca: no máximo 1 por referência a cada 10 s', async () => {
    const a = await unanswered()
    // Recém-criada: o pagamento pode ainda estar chegando ao MP.
    await a.at(10_000)
    expect(searches).toEqual([])
    await a.at(10_001)
    expect(searches).toEqual([a.reference])
    // Dentro dos 10 s da última busca: não busca de novo.
    expect(await a.at(20_000)).toEqual({ estado: 'aguardando' })
    expect(searches).toEqual([a.reference])
    await a.at(20_001)
    expect(searches).toEqual([a.reference, a.reference])
  })

  test.each([
    ['na busca', 'search'],
    ['na leitura do pagamento achado', 'read'],
  ] as const)(
    'MP fora do ar %s → aguardando, e a próxima busca só depois de 10 s',
    async (_, where) => {
      const a = await unanswered({ status: 'approved', status_detail: 'accredited' })
      const down = () => {
        throw new Error('fetch failed')
      }
      if (where === 'search') found = down
      else mp = down
      expect(await a.at(11_000)).toEqual({ estado: 'aguardando' })
      expect(await a.at(16_000)).toEqual({ estado: 'aguardando' })
      expect(searches).toEqual([a.reference])
      expect((await a.tx()).status).toBe('pending')
    },
  )
})

describe('pago um pagamento do carrinho pela conferência, os outros Pix dele são cancelados no MP (P-1127)', () => {
  beforeEach(async () => {
    kick.mockClear()
    await clearPaymentJobs(payload)
  })

  async function twoPix(a: AttemptOptions = {}) {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const other = await attempt({ cart: cart.id })
    const paidOne = await attempt({ ...a, cart: cart.id })
    clock = paidOne.created + 11_000
    cancelPaid = () => other.payment({ status: 'cancelled', status_detail: 'by_collector' })
    return { other, paidOne, cart }
  }

  test('com o id do pagamento: o aprovado vira pedido e o outro Pix do carrinho fecha cancelado', async () => {
    const { other, paidOne, cart } = await twoPix()
    mp = (id) =>
      id === paidOne.paymentId
        ? paidOne.payment({ status: 'approved', status_detail: 'accredited' })
        : other.payment()
    expect(await status(paidOne.reference)).toMatchObject({ estado: 'pago' })
    // A conferência só enfileira; a fila cancela.
    expect(cancels).toEqual([])
    expect(kick).toHaveBeenCalledTimes(1)
    expect(await runOtherPixJobs(payload, gateway)).toEqual([
      { cart: cart.id, paid: paidOne.tx.id },
    ])
    expect(cancels).toEqual([other.paymentId])
    expect(
      (await payload.findByID({ collection: 'transactions', id: other.tx.id, depth: 0 })).status,
    ).toBe('cancelled')
    // A5: o Pix cancelado porque o carrinho foi comprado diz qual compra pagou (a mesma conta), e
    // a tela abre a Confirmação dela, nunca "gere um novo".
    expect(await status(other.reference)).toEqual({
      estado: 'cancelado',
      compra: paidOne.reference,
    })
  })

  test('Pix cancelado num carrinho comprado sem uma compra da conta à vista → cancelado, sem compra', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const a = await attempt({ status: 'cancelled', cart: cart.id })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(await status(a.reference)).toEqual({ estado: 'cancelado' })
  })

  test('Pix cancelado num carrinho comprado por uma tentativa de outra conta → cancelado, sem a referência dela (D-0093)', async () => {
    const cart = await payload.create({
      collection: 'carts',
      data: { items: [{ product: productID, quantity: 2 }], currency: 'BRL' },
    })
    const a = await attempt({ status: 'cancelled', cart: cart.id })
    // A compra que pagou o carrinho é de outra conta: a referência dela nunca vai a esta.
    const theirs = await attempt({ status: 'succeeded', cart: cart.id })
    await payload.db.updateOne({
      collection: 'transactions',
      where: { id: { equals: theirs.tx.id } },
      data: { customer: stranger },
    })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: cart.id } },
      data: { purchasedAt: new Date().toISOString() },
    })
    expect(await status(a.reference)).toEqual({ estado: 'cancelado' })
  })

  test('sem o id (achado pela busca): o aprovado vira pedido e o outro Pix do carrinho fecha cancelado', async () => {
    const { other, paidOne, cart } = await twoPix({ paymentId: null })
    found = () => [{ id: paidOne.paymentId, status: 'approved', payment_method_id: 'pix' }]
    mp = (id) =>
      id === paidOne.paymentId
        ? paidOne.payment({ status: 'approved', status_detail: 'accredited' })
        : other.payment()
    expect(await status(paidOne.reference)).toMatchObject({ estado: 'pago' })
    // A conferência só enfileira; a fila cancela.
    expect(cancels).toEqual([])
    expect(kick).toHaveBeenCalledTimes(1)
    expect(await runOtherPixJobs(payload, gateway)).toEqual([
      { cart: cart.id, paid: paidOne.tx.id },
    ])
    expect(cancels).toEqual([other.paymentId])
    expect(
      (await payload.findByID({ collection: 'transactions', id: other.tx.id, depth: 0 })).status,
    ).toBe('cancelled')
  })
})

/**
 * B2 do item 5 da revisão da etapa 11: a recusa tardia que pausou o cartão (no desafio do 3DS ou
 * na análise) chega à tela pelo estado da compra. Ele diz só que pausou, nunca o prazo (D-0054).
 * Uma conta só destes testes: a pausa vale para a conta inteira.
 */
describe('GET /checkout/estado: o cartão pausado', () => {
  let paused: number
  let pausedToken: string
  beforeAll(async () => {
    const email = `pausada-estado-${stamp}@exemplo.com.br`
    paused = (
      await payload.create({
        collection: 'users',
        data: { email, password: PASSWORD, roles: ['customer'] },
        context: { publicSignup: true },
      })
    ).id
    pausedToken = await sessionToken(payload, { email, password: PASSWORD })
  })
  // O teto de recusas de verdade (o arquivo desliga os limites).
  beforeEach(() => void vi.stubEnv('RATE_LIMITS_OFF', '0'))
  afterEach(() => void vi.unstubAllEnvs())

  /** Uma tentativa recusada da conta de `customer`. */
  const refused = async (customer: number, method: 'pix' | 'card') => {
    const reference = crypto.randomUUID()
    await payload.create({
      collection: 'transactions',
      data: {
        customer,
        amount: 12350,
        currency: 'BRL',
        paymentMethod: 'mercadopago',
        status: 'failed',
        mercadopago: {
          reference,
          paymentId: nextPaymentId(),
          paymentMethodId: method === 'pix' ? 'pix' : 'visa',
          statusDetail: method === 'pix' ? 'rejected_by_bank' : 'cc_rejected_high_risk',
        },
      },
    })
    return reference
  }

  test('sem pausa, o cartão recusado não diz nada da pausa', async () => {
    const reference = await refused(buyer, 'card')
    const body = await (await get(`?ref=${reference}`)).json()
    expect(body).toMatchObject({ estado: 'recusado', forma: 'card' })
    expect(body).not.toHaveProperty('cartaoPausado')
  })

  test('as recusas tardias que pausaram o cartão da conta → recusado com `cartaoPausado`, sem o prazo', async () => {
    const card = await refused(paused, 'card')
    const pix = await refused(paused, 'pix')
    for (let i = 0; i < 3; i++) await countLateCardRefusal(payload, paused)
    const res = await get(`?ref=${card}`, pausedToken)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      estado: 'recusado',
      recusa: refusalKindOf('cc_rejected_high_risk'),
      forma: 'card',
      cartaoPausado: true,
    })
    // O Pix recusado não fala do cartão.
    expect(await (await get(`?ref=${pix}`, pausedToken)).json()).not.toHaveProperty('cartaoPausado')
  })
})
