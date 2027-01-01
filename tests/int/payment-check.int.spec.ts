// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { PAYMENT_CHECK_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { isReleasedMoney } from '@/lib/checkout/purchase'
import { paymentCheckTask, runPaymentCheck } from '@/payments/jobs/paymentCheck'
import { releaseStuckJobs } from '@/payments/jobs/stuckJobs'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import { confirmHeldRefund, releasedCard } from '@/payments/mercadopago/initiate/previousAttempts'
import { markAttempt, NOT_FOUND_IN_MP, settlePayment } from '@/payments/mercadopago/settle'
import type { Transaction } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/**
 * Passo 2.6 do checkout: a conferência periódica (D-0037, P-1121, P-1402, P-1158). A cada
 * 10 min, a fila relê no MP as tentativas abertas: o aviso perdido vira pedido, o Pix vencido
 * fecha, a tentativa sem resposta do MP é buscada pela referência e fecha se o MP não tem nada.
 */
let payload: Payload
const startedAt = new Date()
const MIN = 60_000

/** O MP falso: cada id lido devolve o pagamento guardado; o resto, 404. */
let payments: Map<string, Partial<PaymentResponse> | Error>
let found: Map<string, Partial<PaymentResponse>[]>
let reads: string[]
let cancels: string[]
let cancelResult: (id: string) => Partial<PaymentResponse> | Error
const gateway = (): MercadoPagoGateway => ({
  async createPayment() {
    throw new Error('não usado aqui')
  },
  async getPayment(id) {
    reads.push(id)
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    if (p instanceof Error) throw p
    return p as PaymentResponse
  },
  // Só o pagamento da loja no ar confere a conta (account.ts): aqui, nunca.
  async getAccount() {
    throw new Error('não usado aqui')
  },
  async cancelPayment(id) {
    cancels.push(id)
    const result = cancelResult(id)
    if (result instanceof Error) throw result
    return result as PaymentResponse
  },
  async searchPayments(reference) {
    return (found.get(reference) ?? []) as PaymentResponse[]
  },
})

let productID: number
beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Vela de sete dias',
        slug: `vela-conferencia-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 50,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
})
afterAll(() => deleteDocsCreatedSince(startedAt))
beforeEach(async () => {
  payments = new Map()
  found = new Map()
  reads = []
  cancels = []
  cancelResult = () => Object.assign(new Error('cannot_cancel_order'), { status: 409 })
  await clearPaymentJobs(payload)
})
afterEach(() => vi.restoreAllMocks())

let seq = 0
const nextId = () => `${Date.now()}${String(++seq).padStart(4, '0')}`

/** Tentativa como o `initiatePayment` deixa: Pix com QR mostrado, ou sem resposta do MP. */
async function attempt(
  opts: {
    paymentId?: string | null
    status?: Transaction['status']
    card?: boolean
    customer?: number
  } = {},
) {
  const method = opts.card ? 'visa' : 'pix'
  const cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
  })
  const paymentId = opts.paymentId === undefined ? nextId() : opts.paymentId
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000,
      currency: 'BRL',
      cart: cart.id,
      items: [{ product: productID, quantity: 1, title: 'Vela de sete dias', unitPrice: 5000 }],
      paymentMethod: 'mercadopago',
      ...(opts.customer ? { customer: opts.customer } : {}),
      status: opts.status ?? 'pending',
      mercadopago: {
        reference: crypto.randomUUID(),
        ...(paymentId ? { paymentId } : {}),
        paymentMethodId: method,
      },
    },
  })
  /** O pagamento do MP desta tentativa. */
  const payment = (change: Partial<PaymentResponse> = {}): Partial<PaymentResponse> => ({
    id: paymentId ?? nextId(),
    status: 'pending',
    status_detail: 'pending_waiting_transfer',
    external_reference: tx.mercadopago!.reference!,
    transaction_amount: 50,
    currency_id: 'BRL',
    payment_method_id: method,
    date_of_expiration: new Date(Date.parse(tx.createdAt) + 60 * MIN).toISOString(),
    ...change,
  })
  return { tx, paymentId, payment }
}

const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
const ordersFor = async (txID: number) =>
  (
    await payload.find({
      collection: 'orders',
      depth: 0,
      where: { transactions: { equals: txID } },
    })
  ).docs
/**
 * Roda a conferência como se fosse `minutes` depois de a tentativa ser criada, só nas tentativas
 * dadas (o banco de teste tem as de outros arquivos).
 */
const check = async (tx: Transaction, minutes: number, only: Transaction[] = [tx]) =>
  runPaymentCheck(await createLocalReq({}, payload), gateway(), {
    now: Date.parse(tx.createdAt) + minutes * MIN,
    scope: { id: { in: only.map((t) => t.id) } },
  })

describe('tentativa aberta com o id do MP', () => {
  test('aviso perdido: o MP aprovou e a conferência cria o pedido', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 11)
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(await ordersFor(tx.id)).toHaveLength(1)
  })

  test('o histórico diz que foi a conferência', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 11)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      where: { transaction: { equals: tx.id } },
      sort: '-createdAt',
      limit: 1,
      depth: 0,
    })
    expect(docs[0]?.source).toBe('conferencia')
  })

  test('recusado no MP: fecha a tentativa', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'rejected', status_detail: 'rejected_by_bank' }))
    await check(tx, 11)
    expect((await reload(tx.id)).status).toBe('failed')
  })

  test('Pix vencido que o MP ainda mantém pendente: fecha como vencido', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment())
    await check(tx, 63)
    expect(await reload(tx.id)).toMatchObject({
      status: 'expired',
      mercadopago: { statusDetail: 'expired' },
    })
  })

  test('Pix pendente dentro da validade: fica aberto', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment())
    await check(tx, 30)
    expect((await reload(tx.id)).status).toBe('pending')
    expect(reads).toContain(paymentId)
  })

  test('criada há menos de 10 min: nem lê (o aviso e a tela ainda cuidam dela)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 5)
    expect(reads).not.toContain(paymentId)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test('a leitura de uma falha: as outras seguem, o erro vai ao log só com o id, sem dado do cliente', async () => {
    const a = await attempt()
    const b = await attempt()
    payments.set(a.paymentId!, Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }))
    payments.set(b.paymentId!, b.payment({ status: 'approved', status_detail: 'accredited' }))
    const error = vi.spyOn(payload.logger, 'error')
    await check(b.tx, 11, [a.tx, b.tx])
    expect((await reload(b.tx.id)).status).toBe('succeeded')
    expect((await reload(a.tx.id)).status).toBe('pending')
    expect(error).toHaveBeenCalledWith({
      msg: 'Conferência periódica: falha ao conferir a tentativa',
      transactionID: a.tx.id,
      errorName: 'Error',
      code: 'ECONNRESET',
    })
    expect(JSON.stringify(error.mock.calls)).not.toContain('cliente@exemplo.com.br')
  })

  test('numa situação que a loja não conhece: segue aberta, e o log diz só os ids e a situação (P-2082)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'situacao_nova', status_detail: 'x' }))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 11)
    expect((await reload(tx.id)).status).toBe('pending')
    expect(error.mock.calls).toEqual([
      [
        {
          msg: 'Conferência periódica: tentativa aberta numa situação que a loja não conhece',
          transactionID: tx.id,
          paymentId,
          status: 'situacao_nova',
        },
      ],
    ])
  })

  test.each(['pending', 'in_process', 'approved', 'rejected', 'cancelled'])(
    'situação conhecida (%s): nenhum log de situação desconhecida',
    async (status) => {
      const { tx, paymentId, payment } = await attempt()
      payments.set(paymentId!, payment({ status }))
      const error = vi.spyOn(payload.logger, 'error')
      await check(tx, 30)
      expect(error.mock.calls.map(([entry]) => (entry as { msg?: string }).msg)).not.toContain(
        'Conferência periódica: tentativa aberta numa situação que a loja não conhece',
      )
    },
  )

  test('a rodada passa do tempo: as que faltam ficam para a próxima, e o log diz o grupo em que parou (P-2083)', async () => {
    const a = await attempt()
    const b = await attempt()
    payments.set(a.paymentId!, a.payment())
    payments.set(b.paymentId!, b.payment())
    const realNow = Date.now.bind(Date)
    const read = gateway().getPayment
    const slow = gateway()
    // A 1ª leitura leva mais que o tempo da rodada (2 min).
    slow.getPayment = async (id) => {
      vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 3 * MIN)
      return read(id)
    }
    const warn = vi.spyOn(payload.logger, 'warn')
    const result = await runPaymentCheck(await createLocalReq({}, payload), slow, {
      now: Date.parse(b.tx.createdAt) + 30 * MIN,
      scope: { id: { in: [a.tx.id, b.tx.id] } },
    })
    expect(reads).toEqual([a.paymentId])
    expect(result).toEqual({ checked: 1, failed: 0 })
    expect(warn).toHaveBeenCalledWith({
      msg: 'Conferência periódica: a rodada parou pelo tempo; o resto fica para a próxima',
      group: 'open',
      checked: 1,
      failed: 0,
    })
  })

  test('tentativa em liquidação (`processing`): nada é lido', async () => {
    const processing = await attempt({ status: 'processing' })
    await check(processing.tx, 30)
    expect(reads).not.toContain(processing.paymentId)
  })

  test('marcada "análise longa" e aprovada com valor diferente: vira "valor diferente" e avisa', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'análise longa' },
    })
    payments.set(
      paymentId!,
      payment({ status: 'approved', status_detail: 'accredited', transaction_amount: 51 }),
    )
    await check(tx, 11)
    expect((await reload(tx.id)).paymentIssue).toBe('valor diferente')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-diferente', transaction: tx.id, payment: paymentId },
    ])
  })

  test('marcada "análise longa" e aprovada com o valor certo: vira pedido, sem aviso de dinheiro', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'análise longa' },
    })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 11)
    expect(await reload(tx.id)).toMatchObject({
      status: 'succeeded',
      paymentIssue: 'análise longa',
    })
    expect(await ordersFor(tx.id)).toHaveLength(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})

test('mais tentativas que uma rodada lê: rodízio por página, todas lidas em poucas rodadas', async () => {
  const txs = []
  for (let i = 0; i < 27; i++) {
    const a = await attempt()
    payments.set(a.paymentId!, a.payment())
    txs.push(a)
  }
  const base = Date.parse(txs[26]!.tx.createdAt) + 30 * MIN
  const req = await createLocalReq({}, payload)
  const scope = { id: { in: txs.map((a) => a.tx.id) } }
  // Duas rodadas seguidas (10 min de diferença) leem as 2 páginas.
  const turn = base - (base % (10 * MIN))
  await runPaymentCheck(req, gateway(), { now: turn, scope })
  await runPaymentCheck(req, gateway(), { now: turn + 10 * MIN, scope })
  for (const a of txs) expect(reads).toContain(a.paymentId)
})

describe('Pix criado sem código (sendo gerado no MP, P-1106)', () => {
  /** A order criada sem código ainda, como a tradução a entrega: o meio pode nem vir. */
  const generating = {
    status: 'in_process',
    status_detail: 'in_process',
    awaiting_code: true,
    payment_method_id: undefined,
    date_of_expiration: undefined,
  } as const
  const GENERATING_EXPIRED =
    'ALERTA: Pix sem código passou da validade: tentativa fechada como vencida'

  test('dentro da validade: fica aberto, sem cancelar nem alerta (o código pode chegar)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment(generating))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 30)
    expect(reads).toContain(paymentId)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).status).toBe('pending')
    expect(error).not.toHaveBeenCalled()
  })

  test.each([
    ['sem a validade na leitura (conta da criação da tentativa)', {}],
    ['com a validade na leitura', { payment_method_id: 'pix' }],
  ])(
    'passou da validade e da folga (%s): fecha como vencido, com o alerta no log (decisão C do dono), sem e-mail',
    async (_, change) => {
      const { tx, paymentId, payment } = await attempt()
      const read = payment({ ...generating, ...change })
      if ('payment_method_id' in change) {
        read.date_of_expiration = new Date(Date.parse(tx.createdAt) + 60 * MIN).toISOString()
      }
      payments.set(paymentId!, read)
      const error = vi.spyOn(payload.logger, 'error')
      await check(tx, 61)
      expect((await reload(tx.id)).status).toBe('pending')
      await check(tx, 63)
      expect(cancels).toEqual([])
      expect(await reload(tx.id)).toMatchObject({
        status: 'expired',
        mercadopago: { statusDetail: 'expired' },
      })
      expect(error).toHaveBeenCalledWith({ msg: GENERATING_EXPIRED, transactionID: tx.id })
      expect(await queuedOwnerAlerts(payload)).toEqual([])
    },
  )

  // A order sendo processada pode vir sem a referência (P-1106): a leitura é a do id gravado na
  // própria tentativa. Sem fechar pela validade, o carrinho ficaria preso para sempre (o
  // pagamento novo responde 503 enquanto a leitura não confirma a referência).
  test('sem a referência na leitura, passou da validade: fecha como vencido (o carrinho não fica preso)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ ...generating, external_reference: undefined }))
    await check(tx, 30)
    expect((await reload(tx.id)).status).toBe('pending')
    await check(tx, 63)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).status).toBe('expired')
  })

  test('com OUTRA referência na leitura: nunca fecha (não é desta tentativa)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ ...generating, external_reference: 'outra-referencia' }))
    await check(tx, 63)
    expect((await reload(tx.id)).status).toBe('pending')
  })

  test('há mais de 48 h e sem o meio na leitura: nunca vira "cartão em análise" (o meio vem da tentativa)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment(generating))
    await check(tx, 49 * 60)
    expect(cancels).toEqual([])
    const after = await reload(tx.id)
    expect(after.paymentIssue ?? null).toBeNull()
    expect(after.status).toBe('expired')
  })

  test('Pix com código, vencido, e a leitura sem o meio: fecha como vencido pelo meio da tentativa', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ payment_method_id: undefined }))
    await check(tx, 63)
    expect((await reload(tx.id)).status).toBe('expired')
  })

  test('cartão em análise com a leitura sem o meio: segue cartão (o meio da tentativa), análise longa', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(
      paymentId!,
      payment({ status: 'in_process', status_detail: 'in_review', payment_method_id: undefined }),
    )
    await check(tx, 49 * 60)
    expect(cancels).toEqual([paymentId])
    expect((await reload(tx.id)).paymentIssue).toBe('análise longa')
  })

  test('Pix com código e válido num carrinho já comprado (a fila desistiu): a conferência o cancela', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment())
    cancelResult = () => payment({ status: 'cancelled', status_detail: 'by_collector' })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: typeof tx.cart === 'object' ? tx.cart!.id : tx.cart } },
      data: { purchasedAt: new Date().toISOString() },
    })
    await check(tx, 30)
    expect(cancels).toEqual([paymentId])
    expect((await reload(tx.id)).status).toBe('cancelled')
  })

  test('Pix com código e válido num carrinho aberto: fica (a cliente pode estar pagando)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment())
    await check(tx, 30)
    expect(cancels).toEqual([])
  })
})

describe('tentativa sem resposta do MP (sem id, P-1402)', () => {
  test('mais velha que a validade do Pix e nada no MP: fecha como não encontrada', async () => {
    const { tx } = await attempt({ paymentId: null })
    await check(tx, 63)
    expect(await reload(tx.id)).toMatchObject({
      status: 'failed',
      mercadopago: { statusDetail: NOT_FOUND_IN_MP },
    })
  })

  test('o MP achou um aprovado pela referência: grava o id e cria o pedido', async () => {
    const { tx, payment } = await attempt({ paymentId: null })
    const approved = payment({ id: nextId(), status: 'approved', status_detail: 'accredited' })
    found.set(tx.mercadopago!.reference!, [approved])
    payments.set(String(approved.id), approved)
    await check(tx, 63)
    expect(await reload(tx.id)).toMatchObject({
      status: 'succeeded',
      mercadopago: { paymentId: String(approved.id) },
    })
  })

  test('dentro da validade do Pix: fica (o cliente ainda pode estar pagando)', async () => {
    const { tx } = await attempt({ paymentId: null })
    await check(tx, 30)
    expect((await reload(tx.id)).status).toBe('pending')
  })
})

describe('cartão em análise há mais de 48 h (D-0043)', () => {
  const inReview = { status: 'in_process', status_detail: 'in_review' } as const

  test('o MP cancela: a tentativa fecha (o Pix do carrinho fica livre)', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(inReview))
    cancelResult = () => payment({ status: 'cancelled', status_detail: 'canceled_transaction' })
    await check(tx, 49 * 60)
    expect(cancels).toEqual([paymentId])
    expect((await reload(tx.id)).status).toBe('cancelled')
  })

  test('o MP não deixa cancelar: a marca "análise longa", o aviso ao dono e o alerta uma vez só', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(inReview))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 49 * 60)
    await check(tx, 50 * 60)
    // Marcada, a rodada seguinte nem pede de novo o cancelamento.
    expect(cancels).toEqual([paymentId])
    const after = await reload(tx.id)
    expect(after).toMatchObject({ status: 'pending', paymentIssue: 'análise longa' })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-em-analise', transaction: tx.id, payment: paymentId },
    ])
    expect(
      error.mock.calls.filter(([e]) =>
        (e as { msg: string }).msg.startsWith('ALERTA: cartão em análise'),
      ),
    ).toHaveLength(1)
  })

  test('em análise há menos de 48 h: nem tenta cancelar', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(inReview))
    await check(tx, 47 * 60)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
  })

  test('Pix em análise há mais de 48 h: não é o caso (só o cartão)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ ...inReview, date_of_expiration: undefined }))
    await check(tx, 49 * 60)
    expect(cancels).toEqual([])
    expect(await queuedOwnerAlerts(payload)).not.toContainEqual(
      expect.objectContaining({ kind: 'cartao-em-analise' }),
    )
  })
})

// O cartão aberto fora da análise prende a conta inteira da cliente. Passada 1 hora, a conferência
// o cancela (pendente no MP) ou o marca e avisa (situação desconhecida, leitura sem a referência).
describe('cartão aberto há mais de 1 h', () => {
  const created = {
    status: 'pending',
    status_detail: 'created',
    payment_method_id: 'visa',
  } as const
  const challenge = { ...created, status_detail: 'pending_challenge' } as const
  const ALERTS = (msgs: unknown[][], start: string) =>
    msgs.filter(([e]) => (e as { msg: string }).msg.startsWith(start))

  test.each([
    ['criado', created],
    ['com o desafio do 3DS aberto', challenge],
  ])('pendente (%s) há mais de 1 h: cancelado no MP, a tentativa fecha', async (_, read) => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(read))
    cancelResult = () => payment({ status: 'cancelled', status_detail: 'canceled_transaction' })
    await check(tx, 61)
    expect(cancels).toEqual([paymentId])
    expect((await reload(tx.id)).status).toBe('cancelled')
  })

  test('pendente há menos de 1 h: nem tenta cancelar (o desafio vale 40 min)', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(challenge))
    await check(tx, 50)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
  })

  test('aprovado no instante do cancelamento: vira pedido, nunca fecha', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(created))
    // O cancelamento recusado porque a cliente acabou de concluir: a releitura vê a aprovação.
    cancelResult = () => {
      payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
      return Object.assign(new Error('cannot_cancel_order'), { status: 409 })
    }
    await check(tx, 61)
    expect(cancels).toEqual([paymentId])
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(await ordersFor(tx.id)).toHaveLength(1)
  })

  test('o MP não deixa cancelar: a marca "cartão parado", o aviso ao dono e o alerta uma vez só', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(created))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 61)
    await check(tx, 71)
    // Marcada, a rodada seguinte pede de novo o cancelamento (a recusa pode ter sido passageira),
    // sem avisar de novo.
    expect(cancels).toEqual([paymentId, paymentId])
    expect(await reload(tx.id)).toMatchObject({ status: 'pending', paymentIssue: 'cartão parado' })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-parado', transaction: tx.id, payment: paymentId },
    ])
    expect(ALERTS(error.mock.calls, 'ALERTA: cartão pendente')).toHaveLength(1)
  })

  test('marcada "cartão parado" porque o MP caiu: a rodada seguinte cancela, e a tentativa fecha', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(created))
    cancelResult = () => Object.assign(new Error('fetch failed'), { status: 0 })
    await check(tx, 61)
    expect((await reload(tx.id)).paymentIssue).toBe('cartão parado')
    cancelResult = () => payment({ status: 'cancelled', status_detail: 'canceled_transaction' })
    await check(tx, 71)
    expect(cancels).toEqual([paymentId, paymentId])
    expect((await reload(tx.id)).status).toBe('cancelled')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-parado', transaction: tx.id, payment: paymentId },
    ])
  })

  test('marcada "cartão parado" e depois em análise por mais de 48 h: a "análise longa" toma o lugar dela, e a cliente pode pagar de novo (D-0107)', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment(created))
    await check(tx, 61)
    expect((await reload(tx.id)).paymentIssue).toBe('cartão parado')
    payments.set(paymentId!, payment({ status: 'in_process', status_detail: 'in_review' }))
    await check(tx, 49 * 60)
    const after = await reload(tx.id)
    expect(after).toMatchObject({ status: 'pending', paymentIssue: 'análise longa' })
    expect(releasedCard(after)).toBe(true)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-parado', transaction: tx.id, payment: paymentId },
      { kind: 'cartao-em-analise', transaction: tx.id, payment: paymentId },
    ])
  })

  test('numa situação que a loja não conhece há mais de 1 h: a marca, o aviso e o alerta uma vez só; segue aberto', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment({ status: 'situacao_nova', payment_method_id: 'visa' }))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 30)
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
    await check(tx, 61)
    await check(tx, 71)
    expect(cancels).toEqual([])
    expect(await reload(tx.id)).toMatchObject({ status: 'pending', paymentIssue: 'cartão parado' })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-sem-conferencia', transaction: tx.id, payment: paymentId },
    ])
    expect(ALERTS(error.mock.calls, 'ALERTA: cartão há mais de 1 hora')).toHaveLength(1)
  })

  test.each([
    ['sem a referência', undefined],
    ['com outra referência', 'outra-referencia'],
  ])('lido %s há mais de 1 h: a marca e o aviso, uma vez; nada cancelado', async (_, reference) => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(
      paymentId!,
      payment({ ...created, status: 'in_process', external_reference: reference }),
    )
    await check(tx, 61)
    await check(tx, 71)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).paymentIssue).toBe('cartão parado')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'cartao-sem-conferencia', transaction: tx.id, payment: paymentId },
    ])
  })

  test('em análise há mais de 1 h (e menos de 48 h): nada, é a análise normal', async () => {
    const { tx, paymentId, payment } = await attempt({ card: true })
    payments.set(paymentId!, payment({ status: 'in_process', status_detail: 'in_review' }))
    await check(tx, 5 * 60)
    expect(cancels).toEqual([])
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('Pix numa situação desconhecida há mais de 1 h: não é o caso do cartão (P-2488)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'situacao_nova' }))
    await check(tx, 61)
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
  })

  // O cancelamento que a loja pede volta "cancelado", que não é recusa e não conta no teto da
  // cliente. Lido como recusado, é o banco que recusou (o desafio falhou antes de a loja cancelar),
  // e conta, como qualquer recusa tardia: sem isso, quem testa cartões passaria do teto.
  test.each([
    [
      'cancelado: não conta',
      { status: 'cancelled', status_detail: 'canceled_transaction' },
      'cancelled',
      0,
    ],
    [
      'recusado pelo banco: conta',
      { status: 'rejected', status_detail: 'rejected_by_issuer' },
      'failed',
      1,
    ],
  ] as const)(
    'o cancelamento do desafio aberto responde %s no teto da cliente',
    async (_, answer, closed, counted) => {
      vi.stubEnv('RATE_LIMITS_OFF', '0')
      // A chave do contador é um resumo da conta: conta-se a linha nova da conta, de antes e depois.
      const accountCounters = async () =>
        (
          (
            await (payload.db as unknown as PostgresAdapter).drizzle.execute(
              sql`select count(*)::int as n from rate_limits where key like 'cardRefusalsAccount:%'`,
            )
          ).rows[0] as { n: number }
        ).n
      try {
        const customer = await payload.create({
          collection: 'users',
          data: {
            email: `cancelamento-${Date.now()}@exemplo.com.br`,
            password: 'senha-longa-de-teste-123',
            roles: ['customer'],
          },
        })
        const { tx, paymentId, payment } = await attempt({ card: true, customer: customer.id })
        payments.set(paymentId!, payment(challenge))
        await payload.update({
          collection: 'transactions',
          id: tx.id,
          data: { mercadopago: { statusDetail: 'pending_challenge' } },
        })
        cancelResult = () => payment(answer)
        const before = await accountCounters()
        await check(tx, 61)
        expect((await reload(tx.id)).status).toBe(closed)
        expect(await accountCounters()).toBe(before + counted)
      } finally {
        vi.unstubAllEnvs()
      }
    },
  )
})

// Item 2.9 da auditoria (decisão do dono, 17/12/2026): o Pix em análise no MP não tem prazo e
// prende o carrinho. Passadas 24 h, o aviso ao dono por e-mail, uma vez por tentativa, sem fechar
// a tentativa nem pedir o cancelamento: o Pix em análise pode virar pago.
describe('Pix em análise há mais de 24 h (item 2.9)', () => {
  const inReview = {
    status: 'in_process',
    status_detail: 'in_review',
    date_of_expiration: undefined,
  } as const
  const PIX_REVIEW_ALERT = 'ALERTA: Pix em análise no Mercado Pago há mais de 24 h: conferir'

  test('passou de 24 h: a marca "análise longa", o aviso ao dono e o alerta uma vez só; segue aberto', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment(inReview))
    const error = vi.spyOn(payload.logger, 'error')
    await check(tx, 25 * 60)
    await check(tx, 26 * 60)
    expect(cancels).toEqual([])
    expect(await reload(tx.id)).toMatchObject({ status: 'pending', paymentIssue: 'análise longa' })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'pix-em-analise', transaction: tx.id, payment: paymentId },
    ])
    expect(
      error.mock.calls.filter(([e]) => (e as { msg: string }).msg === PIX_REVIEW_ALERT),
    ).toEqual([[{ msg: PIX_REVIEW_ALERT, transactionID: tx.id, paymentId }]])
  })

  test('em análise há menos de 24 h: nada', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment(inReview))
    await check(tx, 23 * 60)
    expect((await reload(tx.id)).paymentIssue ?? null).toBeNull()
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('avisado e aprovado depois: vira pedido (a marca não fecha a tentativa)', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment(inReview))
    await check(tx, 25 * 60)
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 27 * 60)
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(await ordersFor(tx.id)).toHaveLength(1)
  })

  test('Pix sendo gerado não é "em análise": nunca este aviso', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(
      paymentId!,
      payment({ ...inReview, status_detail: 'in_process', awaiting_code: true }),
    )
    await check(tx, 25 * 60)
    expect(await queuedOwnerAlerts(payload)).not.toContainEqual(
      expect.objectContaining({ kind: 'pix-em-analise' }),
    )
  })
})

describe('tentativa encerrada sem pedido (7 dias)', () => {
  test('Pix cancelado que o MP aprovou depois: a marca "aprovado sem pedido" e o aviso', async () => {
    const { tx, paymentId, payment } = await attempt({ status: 'cancelled' })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 60)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: paymentId },
    ])
  })

  test('fechada como não encontrada e o pagamento aparece aprovado pela referência: vira pedido', async () => {
    const { tx, payment } = await attempt({ paymentId: null })
    await check(tx, 63)
    expect((await reload(tx.id)).mercadopago?.statusDetail).toBe(NOT_FOUND_IN_MP)
    const approved = payment({ id: nextId(), status: 'approved', status_detail: 'accredited' })
    found.set(tx.mercadopago!.reference!, [approved])
    payments.set(String(approved.id), approved)
    await check(tx, 2 * 60)
    expect((await reload(tx.id)).status).toBe('succeeded')
  })

  test('encerrada há mais de 7 dias: não é lida', async () => {
    const { tx, paymentId } = await attempt({ status: 'cancelled' })
    await check(tx, 8 * 24 * 60)
    expect(reads).not.toContain(paymentId)
  })

  // P-1160 (escolha do dono, 17/12/2026): a "análise longa" não é marca de dinheiro. O cartão
  // que ficou mais de 48 h em análise e o MP aprovou depois que a tentativa fechou é dinheiro
  // recebido sem pedido: a marca de dinheiro toma o lugar dela, com o aviso ao dono.
  test('marcada "análise longa", fechada e aprovada depois: lida, vira "aprovado sem pedido" e avisa', async () => {
    const { tx, paymentId, payment } = await attempt({ status: 'cancelled', card: true })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'análise longa' },
    })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 60)
    expect(reads).toContain(paymentId)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: paymentId },
    ])
    // A marca de dinheiro não volta a ser trocada: a rodada seguinte não avisa de novo.
    await check(tx, 70)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('nenhuma marca toma o lugar de outra de dinheiro, e a "análise longa" não toma nem a dela', async () => {
    const { tx, payment } = await attempt({ card: true })
    for (const existing of ['aprovado sem pedido', 'análise longa'] as const) {
      const marked = await payload.update({
        collection: 'transactions',
        id: tx.id,
        data: { paymentIssue: existing },
      })
      const req = await createLocalReq({}, payload)
      const pay = payment({ status: 'in_process' }) as PaymentResponse
      expect(await markAttempt(req, marked, pay, 'análise longa', 'cartao-em-analise')).toBe(false)
      expect((await reload(tx.id)).paymentIssue).toBe(existing)
    }
    // Marca de dinheiro também não toma o lugar de outra de dinheiro.
    const marked = await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'aprovado sem pedido' },
    })
    const req = await createLocalReq({}, payload)
    const pay = payment({ status: 'approved', status_detail: 'accredited' }) as PaymentResponse
    expect(await markAttempt(req, marked, pay, 'valor diferente', 'valor-diferente')).toBe(false)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})

// P-2081: o dono reembolsa no Mercado Pago e o aviso dele se perde; a conta da cliente ficava presa.
describe('marcada com dinheiro sem pedido, à espera do reembolso (120 dias)', () => {
  const DAY = 24 * 60
  async function held(
    status: Transaction['status'],
    {
      issue = 'aprovado sem pedido',
      detail = 'accredited',
      ...opts
    }: {
      issue?: 'aprovado sem pedido' | 'valor diferente'
      detail?: string | null
      paymentId?: null
    } = {},
  ) {
    const a = await attempt({ status, card: true, ...opts })
    await payload.update({
      collection: 'transactions',
      id: a.tx.id,
      data: { paymentIssue: issue, mercadopago: { ...a.tx.mercadopago, statusDetail: detail } },
    })
    return a
  }

  test.each(['failed', 'cancelled', 'expired', 'refunded'] as const)(
    '%s, reembolsada no Mercado Pago sem o aviso chegar: a loja lê, e a tentativa não segura mais a cliente',
    async (status) => {
      const { tx, paymentId, payment } = await held(status)
      payments.set(paymentId!, payment({ status: 'refunded', status_detail: 'refunded' }))
      await check(tx, 60 * DAY)
      expect(reads).toEqual([paymentId])
      const after = await reload(tx.id)
      expect(after).toMatchObject({ status, mercadopago: { statusDetail: 'refunded' } })
      expect(isReleasedMoney(after)).toBe(true)
      // Como no aviso do Mercado Pago: o dono fica sabendo do estorno, uma vez.
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'estorno-sem-pedido', transaction: tx.id, payment: paymentId },
      ])
      // Resolvida: não é mais lida.
      await check(tx, 60 * DAY + 10)
      expect(reads).toEqual([paymentId])
    },
  )

  test.each([
    ['valor diferente', { issue: 'valor diferente' }],
    ['sem o detalhe gravado', { detail: null }],
    ['com estorno parcial', { detail: 'partially_refunded' }],
  ] as const)('também a marcada %s', async (_name, opts) => {
    const { tx, paymentId, payment } = await held('expired', opts)
    payments.set(paymentId!, payment({ status: 'refunded', status_detail: 'refunded' }))
    await check(tx, DAY)
    expect(reads).toEqual([paymentId])
    expect(isReleasedMoney(await reload(tx.id))).toBe(true)
  })

  test('sem o id gravado: achada pela referência', async () => {
    const { tx, payment } = await held('expired', { paymentId: null, issue: 'valor diferente' })
    const refunded = payment({
      status: 'refunded',
      status_detail: 'refunded',
      transaction_amount: 51,
    })
    payments.set(String(refunded.id), refunded)
    found.set(tx.mercadopago!.reference!, [refunded])
    await check(tx, DAY)
    expect(isReleasedMoney(await reload(tx.id))).toBe(true)
  })

  // O valor que a loja não sabia ler, depois do conserto: a compra vale, como em qualquer leitura.
  test('"valor diferente" que agora confere: vira pedido', async () => {
    const { tx, paymentId, payment } = await held('failed', { issue: 'valor diferente' })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, DAY)
    expect((await reload(tx.id)).status).toBe('succeeded')
    expect(await ordersFor(tx.id)).toHaveLength(1)
  })

  test('ainda aprovada: nada muda, e o dono não é avisado de novo a cada rodada', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const { tx, paymentId, payment } = await held('cancelled')
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    const before = await reload(tx.id)
    for (const minutes of [DAY, DAY + 10, DAY + 20]) await check(tx, minutes)
    expect(reads).toEqual([paymentId, paymentId, paymentId])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect(await reload(tx.id)).toEqual(before)
    expect(error).not.toHaveBeenCalled()
  })

  test('mais tentativas que o teto: 5 por rodada, em rodízio, sem tirar a vez das contestadas', async () => {
    const many = []
    for (let i = 0; i < 6; i++) {
      const a = await held('cancelled')
      payments.set(a.paymentId!, a.payment({ status: 'approved', status_detail: 'accredited' }))
      many.push(a)
    }
    const dispute = await held('cancelled', { detail: 'in_process' })
    payments.set(
      dispute.paymentId!,
      dispute.payment({ status: 'charged_back', status_detail: 'in_process' }),
    )
    const all = [...many, dispute]
    const base = Date.parse(dispute.tx.createdAt) + DAY * MIN
    const round = async (now: number) => {
      reads = []
      await runPaymentCheck(await createLocalReq({}, payload), gateway(), {
        now,
        scope: { id: { in: all.map(({ tx }) => tx.id) } },
      })
      return reads
    }
    // 2 páginas: a volta do relógio que lê a 1ª, e a seguinte.
    const start = base - (base % (20 * MIN))
    const first = await round(start)
    const second = await round(start + 10 * MIN)
    const heldIds = many.map(({ paymentId }) => paymentId)
    expect(first.filter((id) => heldIds.includes(id))).toHaveLength(5)
    expect(first).toContain(dispute.paymentId)
    expect(second).toContain(dispute.paymentId)
    expect(new Set([...first, ...second])).toEqual(new Set(all.map(({ paymentId }) => paymentId)))
  })

  test('criada há mais de 120 dias: não é lida', async () => {
    const { tx } = await held('expired')
    await check(tx, 121 * DAY)
    expect(reads).toEqual([])
  })
})

describe('tentativa fechada como estornada, sem pedido (120 dias)', () => {
  const DAY = 24 * 60

  test('aprovada depois (a contestação que se resolveu): lida até 120 dias, ganha a marca e o aviso uma vez só', async () => {
    const { tx, paymentId, payment } = await attempt({ status: 'refunded', card: true })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 119 * DAY)
    expect(await reload(tx.id)).toMatchObject({
      status: 'refunded',
      paymentIssue: 'aprovado sem pedido',
    })
    expect(await ordersFor(tx.id)).toHaveLength(0)
    // Marcada, segue lida, à espera do reembolso, sem outro aviso.
    await check(tx, 119 * DAY + 10)
    expect(reads).toEqual([paymentId, paymentId])
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: paymentId },
    ])
  })

  test('há mais de 120 dias: não é lida', async () => {
    const { tx } = await attempt({ status: 'refunded' })
    await check(tx, 121 * DAY)
    expect(reads).toEqual([])
  })

  test('marcada "análise longa" antes de fechar: é lida (não é marca de dinheiro)', async () => {
    const { tx, paymentId, payment } = await attempt({ status: 'refunded', card: true })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { paymentIssue: 'análise longa' },
    })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, DAY)
    expect((await reload(tx.id)).paymentIssue).toBe('aprovado sem pedido')
  })

  test('muitas estornadas: no máximo 5 por rodada', async () => {
    const txs = []
    for (let i = 0; i < 6; i++) {
      const a = await attempt({ status: 'refunded' })
      payments.set(a.paymentId!, a.payment({ status: 'refunded', status_detail: 'refunded' }))
      txs.push(a.tx)
    }
    const base = Date.parse(txs[5]!.createdAt) + DAY * MIN
    // A volta do rodízio que lê a 1ª página (2 páginas).
    await runPaymentCheck(await createLocalReq({}, payload), gateway(), {
      now: base - (base % (20 * MIN)),
      scope: { id: { in: txs.map((t) => t.id) } },
    })
    expect(reads).toHaveLength(5)
  })

  // A conferência lê a mesma tentativa muitas vezes: a leitura que não traz o detalhe não pode
  // valer como novidade a cada rodada.
  test.each(['refunded', 'charged_back'] as const)(
    'lida %s sem o detalhe em 2 rodadas: no máximo 1 aviso ao dono',
    async (status) => {
      const { tx, paymentId, payment } = await attempt({ status: 'refunded', card: true })
      payments.set(paymentId!, payment({ status, status_detail: undefined }))
      await check(tx, DAY)
      await check(tx, DAY + 10)
      expect(reads).toEqual([paymentId, paymentId])
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'estorno-sem-pedido', transaction: tx.id, payment: paymentId },
      ])
    },
  )
})

describe('marcada e contestada (120 dias)', () => {
  const DAY = 24 * 60
  async function disputed(
    status: Transaction['status'],
    { detail = 'in_process', ...opts }: { detail?: string; paymentId?: null } = {},
  ) {
    const a = await attempt({ status, card: true, ...opts })
    await payload.update({
      collection: 'transactions',
      id: a.tx.id,
      data: {
        paymentIssue: 'aprovado sem pedido',
        mercadopago: { ...a.tx.mercadopago, statusDetail: 'accredited' },
      },
    })
    const dispute = a.payment({
      status: 'charged_back',
      status_detail: detail,
      ...(opts.paymentId === null ? { transaction_amount: 51 } : {}),
    }) as PaymentResponse
    // Como o aviso do MP a aplica.
    payments.set(String(dispute.id), dispute)
    found.set(a.tx.mercadopago!.reference!, [dispute])
    await settlePayment(await createLocalReq({}, payload), dispute)
    await confirmHeldRefund(await createLocalReq({}, payload), gateway(), dispute)
    await clearPaymentJobs(payload)
    return { ...a, dispute }
  }

  test('numa situação que a loja não conhece: segue lida, e a que volta a aprovada avisa', async () => {
    const { tx, paymentId, payment } = await disputed('expired', { detail: 'nova' })
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, DAY)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'aprovado-sem-pedido', transaction: tx.id, payment: paymentId },
    ])
  })

  test('sem o id gravado: achada pela referência, a que volta a aprovada avisa, uma vez só', async () => {
    const { tx, dispute } = await disputed('failed', { paymentId: null })
    const id = String(dispute.id)
    const approved = { ...dispute, status: 'approved', status_detail: 'accredited' }
    payments.set(id, approved)
    found.set(tx.mercadopago!.reference!, [approved])
    await check(tx, DAY)
    await check(tx, DAY + 10)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'valor-diferente', transaction: tx.id, payment: id },
    ])
  })

  test.each(['failed', 'cancelled', 'expired', 'refunded'] as const)(
    '%s, e o aviso do MP se perdeu: a que volta a aprovada barra de novo e avisa o dono, uma vez só',
    async (status) => {
      const { tx, paymentId, payment } = await disputed(status)
      // Na recusada, só o valor diferente é dinheiro sem pedido: com o valor certo, vira pedido.
      const amount = status === 'failed' ? { transaction_amount: 51 } : {}
      payments.set(
        paymentId!,
        payment({ status: 'approved', status_detail: 'accredited', ...amount }),
      )
      await check(tx, 60 * DAY)
      await check(tx, 60 * DAY + 10)
      expect(await reload(tx.id)).toMatchObject({
        status,
        mercadopago: { statusDetail: 'accredited' },
      })
      expect(await queuedOwnerAlerts(payload)).toEqual([
        {
          kind: status === 'failed' ? 'valor-diferente' : 'aprovado-sem-pedido',
          transaction: tx.id,
          payment: paymentId,
        },
      ])
      // Marcada e aprovada, já avisada: segue lida, à espera do reembolso, sem outro aviso.
      expect(reads).toEqual([paymentId, paymentId])
    },
  )

  test('ainda em disputa: nenhum aviso novo; o andamento avisa', async () => {
    const { tx, paymentId, payment } = await disputed('expired')
    payments.set(paymentId!, payment({ status: 'charged_back', status_detail: 'in_process' }))
    await check(tx, DAY)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    payments.set(paymentId!, payment({ status: 'charged_back', status_detail: 'settled' }))
    await check(tx, DAY + 10)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estorno-sem-pedido', transaction: tx.id, payment: paymentId },
    ])
  })

  test('criada há mais de 120 dias: não é lida', async () => {
    const { tx } = await disputed('expired')
    await check(tx, 121 * DAY)
    expect(reads).toEqual([])
  })
})

describe('tentativa paga (120 dias)', () => {
  test('estornada depois no MP: marca o pedido e avisa o dono', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    await check(tx, 11)
    const [order] = await ordersFor(tx.id)
    await clearPaymentJobs(payload)
    payments.set(paymentId!, payment({ status: 'refunded', status_detail: 'refunded' }))
    await check(tx, 30 * 24 * 60)
    expect(
      (await payload.findByID({ collection: 'orders', id: order!.id, depth: 0 })).paymentIssue,
    ).toBe('estornado')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'estornado', order: order!.id, transaction: tx.id, payment: paymentId },
    ])
  })

  test('paga há mais de 120 dias: não é lida', async () => {
    const { tx, paymentId } = await attempt({ status: 'succeeded' })
    await check(tx, 121 * 24 * 60)
    expect(reads).not.toContain(paymentId)
  })
})

describe('a tarefa na fila', () => {
  const task = () => payload.config.jobs.tasks?.find((t) => t.slug === PAYMENT_CHECK_TASK)

  test('agendada a cada 10 min na fila do pagamento, sem tentar de novo (a próxima rodada vem em 10 min)', () => {
    expect(task()?.schedule).toEqual([
      expect.objectContaining({ cron: '*/10 * * * *', queue: PAYMENT_QUEUE }),
    ])
    expect(task()?.retries).toBe(0)
  })

  test('a tarefa confere com o MP que recebe, marcando a origem "conferencia"', async () => {
    const { tx, paymentId, payment } = await attempt()
    payments.set(paymentId!, payment({ status: 'approved', status_detail: 'accredited' }))
    // Sem escopo, a tarefa lê uma página do rodízio, a mais velha primeiro: as outras tentativas
    // abertas (as dos testes de cima e as que rodadas anteriores deixaram no banco de teste,
    // P-2040) ficam fora, para a página ser sempre a desta.
    await payload.db.updateMany({
      collection: 'transactions',
      where: {
        and: [{ status: { equals: 'pending' } }, { id: { not_equals: tx.id } }],
      },
      data: { status: 'failed' },
    })
    const req = await createLocalReq({}, payload)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(tx.createdAt) + 11 * MIN })
    try {
      const handler = paymentCheckTask(gateway).handler as (args: unknown) => Promise<unknown>
      await handler({ input: {}, req, job: {} })
    } finally {
      vi.useRealTimers()
    }
    expect((await reload(tx.id)).status).toBe('succeeded')
  })
})

test('a rodada da fila divide o mesmo `req` entre as tarefas: a conferência não muda o contexto dele', async () => {
  const req = await createLocalReq({}, payload)
  await runPaymentCheck(req, gateway(), { scope: { id: { equals: -1 } } })
  expect(req.context.paymentSource).toBeUndefined()
})

describe('tarefa presa em `processing` (P-1158)', () => {
  /** Uma tarefa da fila que ficou `processing` há `minutes` minutos (o processo caiu no meio). */
  async function stuck(minutes: number) {
    const job = await payload.jobs.queue({
      task: 'outrosPix',
      queue: PAYMENT_QUEUE,
      input: { cart: 1, paid: 2 },
    })
    const db = payload.db as unknown as PostgresAdapter
    await db.drizzle.execute(
      sql`update payload_jobs set processing = true, updated_at = now() - make_interval(mins => ${minutes}) where id = ${job.id}`,
    )
    return job.id
  }
  const processing = async (id: number | string) =>
    (await payload.findByID({ collection: 'payload-jobs', id, depth: 0 })).processing

  test('presa há mais de 15 min: solta para rodar de novo, com o aviso no log (só o id e a tarefa)', async () => {
    const id = await stuck(20)
    const warn = vi.spyOn(payload.logger, 'warn')
    await releaseStuckJobs(await createLocalReq({}, payload))
    expect(await processing(id)).toBe(false)
    expect(warn).toHaveBeenCalledWith({
      msg: 'Fila do pagamento: tarefa presa solta para rodar de novo',
      jobID: id,
      taskSlug: 'outrosPix',
    })
  })

  test('em curso há pouco: fica (pode estar rodando agora)', async () => {
    const id = await stuck(5)
    await releaseStuckJobs(await createLocalReq({}, payload))
    expect(await processing(id)).toBe(true)
  })

  test('o agendamento da conferência solta as presas antes de decidir', async () => {
    const id = await stuck(20)
    const beforeSchedule = payload.config.jobs.tasks?.find((t) => t.slug === PAYMENT_CHECK_TASK)
      ?.schedule?.[0]?.hooks?.beforeSchedule
    expect(beforeSchedule).toBeTypeOf('function')
    await payload.jobs.handleSchedules({ queue: PAYMENT_QUEUE })
    expect(await processing(id)).toBe(false)
  })
})
