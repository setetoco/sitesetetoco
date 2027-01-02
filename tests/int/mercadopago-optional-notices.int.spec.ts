// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'
import { openedAlertOf, runChargebackNotice } from '@/payments/jobs/chargebackNotice'
import { fraudAlertTask, runFraudAlert, type FraudAlertInput } from '@/payments/jobs/fraudAlert'
import { CHARGEBACK_NOTICE_TASK, FRAUD_ALERT_TASK } from '@/payments/jobs/names'
import { runPaymentCheck } from '@/payments/jobs/paymentCheck'
import { tryRequest } from '@/payments/jobs/tries'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import type { ChargebackCase, DisputesClient, Lookup } from '@/payments/mercadopago/disputes'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import {
  type NotifyOptions,
  signedNotification,
  webhookRequest,
} from '../helpers/mercadopagoWebhook'
import {
  clearPaymentAlertMarks,
  clearPaymentJobs,
  queuedOwnerAlerts,
} from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/** O "adiantar a fila" (o `after` do Next), espiado: o teste roda a fila na mão. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

/**
 * Os avisos opcionais do Mercado Pago (lista dos avisos, 02/01/2027): contestação, alerta de
 * fraude e reclamação, nos formatos da documentação de notificações opcionais, e a mesma entrega
 * assinada repetida. O aviso de order tem o arquivo dele (`mercadopago-webhook.int.spec.ts`).
 */
let payload: Payload
const startedAt = new Date()
const SECRET = 'segredo-de-teste-dos-avisos'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
let payments: Map<string, Partial<PaymentResponse>>
let getCalls: number

const gateway = (): MercadoPagoGateway => ({
  async createPayment() {
    throw new Error('não usado aqui')
  },
  async getPayment(id) {
    getCalls++
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    return p as PaymentResponse
  },
  async getAccount() {
    throw new Error('não usado aqui')
  },
  async cancelPayment() {
    throw new Error('não usado aqui')
  },
  async searchPayments() {
    return []
  },
})
const handler = mercadoPagoAdapter({ gateway }).endpoints!.find(
  (e) => e.path === '/webhooks',
)!.handler

const notify = async (dataId: string, opts: Partial<NotifyOptions> = {}) =>
  handler(await webhookRequest(payload, dataId, { secret: SECRET, ...opts }))

let seq = Math.floor(Math.random() * 1_000_000_000)
const nextNumber = () => String(++seq)
const nextOrder = () => `ORDTST${nextNumber()}AVISO`

let productID: number

/** A tentativa pendente de uma compra, com a order do Mercado Pago ainda sem leitura. */
async function pendingAttempt(orderId: string) {
  const cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
  })
  return payload.create({
    collection: 'transactions',
    data: {
      customerEmail: 'cliente@exemplo.com.br',
      amount: 5000,
      currency: 'BRL',
      cart: cart.id,
      items: [{ product: productID, quantity: 1, title: 'Guia de miçangas', unitPrice: 5000 }],
      paymentMethod: 'mercadopago',
      status: 'pending',
      mercadopago: { paymentId: orderId, reference: crypto.randomUUID() },
    },
  })
}

/** O aviso de order aprovado da tentativa (o caminho de sempre); devolve o pedido que nasceu. */
async function approveAttempt(tx: Awaited<ReturnType<typeof pendingAttempt>>, orderId: string) {
  payments.set(orderId, {
    id: orderId,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: 50,
    currency_id: 'BRL',
    external_reference: tx.mercadopago!.reference!,
  })
  expect(await (await notify(orderId)).json()).toMatchObject({ result: 'order-created' })
  const reread = await payload.findByID({ collection: 'transactions', id: tx.id, depth: 0 })
  return reread.order as number
}

/** Um pedido pago: a tentativa pendente e o aviso de order aprovado. */
async function paidOrder(orderId: string) {
  const tx = await pendingAttempt(orderId)
  return { tx, order: await approveAttempt(tx, orderId) }
}

/** Espera, pelo próprio Postgres, uma consulta parada numa trava (o sinal, nunca um tempo fixo). */
async function waitForLockWait(): Promise<void> {
  const { drizzle } = payload.db as unknown as PostgresAdapter
  for (let i = 0; i < 200; i++) {
    const { rows } = await drizzle.execute(
      sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`,
    )
    if (rows.length > 0) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Nenhuma consulta esperou a trava')
}

/** As tarefas de um tipo na fila, sem rodar. */
async function queued(task: string): Promise<Record<string, unknown>[]> {
  const { docs } = await payload.find({
    collection: 'payload-jobs',
    where: { taskSlug: { equals: task } },
    sort: 'createdAt',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  return docs.map((job) => job.input as Record<string, unknown>)
}

const jobReq = (): Promise<PayloadRequest> => createLocalReq({}, payload)

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Guia de miçangas',
        slug: `guia-avisos-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 1000,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
})
beforeEach(async () => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  payments = new Map()
  getCalls = 0
  kick.mockClear()
  await clearPaymentJobs(payload)
  await clearPaymentAlertMarks(payload)
})
afterEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  vi.restoreAllMocks()
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('a mesma entrega assinada (T1)', () => {
  test('repetida dentro da janela: passa uma vez só, e a 2ª nem lê o Mercado Pago', async () => {
    const orderId = nextOrder()
    payments.set(orderId, { id: orderId, status: 'pending', external_reference: 'sem-tentativa' })
    const { url, headers, body } = signedNotification(orderId, { secret: SECRET })
    const delivery = async () =>
      handler(Object.assign(await jobReq(), { url, headers: new Headers(headers), data: body }))
    expect((await delivery()).status).toBe(200)
    expect(getCalls).toBe(1)
    const again = await delivery()
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ received: true, result: 'repeated' })
    expect(getCalls).toBe(1)
  })

  test('a entrega que falhou (500) passa de novo: só a tratada conta como vista', async () => {
    const orderId = nextOrder()
    const { url, headers, body } = signedNotification(orderId, { secret: SECRET })
    const delivery = async () =>
      handler(Object.assign(await jobReq(), { url, headers: new Headers(headers), data: body }))
    // O Mercado Pago fora na 1ª leitura.
    payments.set(orderId, {
      get status(): string {
        throw new Error('fora do ar')
      },
    } as never)
    expect((await delivery()).status).toBe(500)
    payments.set(orderId, { id: orderId, status: 'pending', external_reference: 'sem-tentativa' })
    const again = await delivery()
    expect(again.status).toBe(200)
    expect(await again.json()).not.toEqual({ received: true, result: 'repeated' })
  })

  test('a entrega que quebrou no meio (uma exceção) também passa de novo', async () => {
    const orderId = nextOrder()
    payments.set(orderId, { id: orderId, status: 'pending', external_reference: 'sem-tentativa' })
    const { url, headers, body } = signedNotification(orderId, { secret: SECRET })
    const broken = {
      get type(): string {
        throw new Error('corpo ilegível')
      },
    }
    const delivery = async (data: unknown) =>
      handler(Object.assign(await jobReq(), { url, headers: new Headers(headers), data }))
    await expect(delivery(broken)).rejects.toThrow('corpo ilegível')
    const again = await delivery(body)
    expect(await again.json()).not.toEqual({ received: true, result: 'repeated' })
  })

  test('assinatura com mais de um `v1`: recusada', async () => {
    const orderId = nextOrder()
    payments.set(orderId, { id: orderId, status: 'pending', external_reference: 'sem-tentativa' })
    const { url, headers, body } = signedNotification(orderId, { secret: SECRET })
    const signature = headers.get('x-signature')!
    const [ts, v1] = signature.split(',')
    headers.set('x-signature', `${ts},v1=${'0'.repeat(64)},${v1}`)
    const res = await handler(Object.assign(await jobReq(), { url, headers, data: body }))
    expect(res.status).toBe(401)
    expect(getCalls).toBe(0)
  })

  test('outra assinatura do mesmo aviso (o reenvio do Mercado Pago) passa', async () => {
    const orderId = nextOrder()
    payments.set(orderId, { id: orderId, status: 'pending', external_reference: 'sem-tentativa' })
    await notify(orderId)
    await notify(orderId)
    expect(getCalls).toBe(2)
  })
})

describe('contestação (C1)', () => {
  /** O aviso "Contestações" como no exemplo da documentação: o id do endereço não é a order. */
  const chargebackBody = (orderId: unknown) => ({
    type: 'order',
    action: 'order.charged_back',
    data: { id: orderId, status: 'charged_back', status_detail: 'in_process' },
  })

  test('com `type=topic_chargebacks_wh` no endereço: 200 sem ler nada, a fila relê a order e marca o pedido', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    payments.set(orderId, {
      ...payments.get(orderId),
      status: 'charged_back',
      status_detail: 'in_process',
    })
    const reads = getCalls
    const res = await notify('123456', {
      type: 'topic_chargebacks_wh',
      body: chargebackBody(orderId),
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true, result: 'queued' })
    expect(getCalls).toBe(reads)
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([{ order: orderId }])
    expect(kick).toHaveBeenCalled()

    // A marca vem da order relida; o caso, que esta order ainda não traz, fica para a fila.
    await expect(
      runChargebackNotice(await jobReq(), gateway(), { order: orderId }),
    ).rejects.toThrow('Contestação: sem o caso na order: tentar de novo')
    expect(getCalls).toBe(reads + 1)
    const marked = await payload.findByID({ collection: 'orders', id: order, depth: 0 })
    expect(marked.paymentIssue).toBe('contestado')
  })

  test('o `ORD…` só no endereço (assinado): vale ele; em minúsculas, a fila recebe em maiúsculas', async () => {
    const orderId = nextOrder()
    expect(
      (await notify(orderId, { type: 'topic_chargebacks_wh', body: chargebackBody(undefined) }))
        .status,
    ).toBe(200)
    const lower = nextOrder()
    await notify('123456', {
      type: 'topic_chargebacks_wh',
      body: chargebackBody(lower.toLowerCase()),
    })
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([{ order: orderId }, { order: lower }])
  })

  test('`ORD…` no endereço e outro no corpo: vale o do endereço, que é o assinado', async () => {
    const signed = nextOrder()
    const other = nextOrder()
    await notify(signed, { type: 'topic_chargebacks_wh', body: chargebackBody(other) })
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([{ order: signed }])
  })

  test('`delivery_cancellation` não é alerta de fraude: ignorado, nada na fila', async () => {
    const res = await notify(nextNumber(), {
      type: 'delivery_cancellation',
      body: { id: '1', type: 'delivery_cancellation', data: { payment_id: 1 } },
    })
    expect(await res.json()).toEqual({ received: true, result: 'ignored' })
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([])
  })

  test('só com o corpo (sem `type` nem `data.id` no endereço): o mesmo caminho', async () => {
    const orderId = nextOrder()
    const res = await notify('', { noDataId: true, noType: true, body: chargebackBody(orderId) })
    expect(res.status).toBe(200)
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([{ order: orderId }])
  })

  test.each([
    ['sem id', undefined],
    ['id que não é de order', '123456'],
    ['texto solto', 'ORD<script>'],
  ])('%s no corpo: 400, erro no log, nada na fila', async (_, orderId) => {
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notify('123456', {
      type: 'topic_chargebacks_wh',
      body: chargebackBody(orderId),
    })
    expect(res.status).toBe(400)
    expect(error).toHaveBeenCalledWith({
      msg: 'Webhook do Mercado Pago: contestação sem o id da order',
    })
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([])
  })

  test('a order do corpo que não existe no Mercado Pago: a tarefa para, com o aviso no log', async () => {
    const warn = vi.spyOn(payload.logger, 'warn')
    const orderId = nextOrder()
    await runChargebackNotice(await jobReq(), gateway(), { order: orderId })
    expect(warn).toHaveBeenCalledWith({
      msg: 'Aviso de contestação do Mercado Pago para order inexistente',
      paymentId: orderId,
    })
  })

  test('a leitura da order que falha lança: a fila tenta de novo', async () => {
    const failing: MercadoPagoGateway = {
      ...gateway(),
      getPayment: async () => {
        throw Object.assign(new Error('fora do ar'), { status: 503 })
      },
    }
    await expect(
      runChargebackNotice(await jobReq(), failing, { order: nextOrder() }),
    ).rejects.toThrow('tentar de novo')
  })
})

describe('contestação até o fim (C2, C3)', () => {
  let cases: Map<string, Lookup<ChargebackCase>>
  let caseCalls: number
  const disputes = (): DisputesClient => ({
    async paymentReference() {
      throw new Error('não usado aqui')
    },
    async chargeback(id) {
      caseCalls++
      return cases.get(id) ?? { ok: false, reason: 'not-found' }
    },
  })
  const open = (change: Partial<ChargebackCase> = {}): Lookup<ChargebackCase> => ({
    ok: true,
    value: {
      deadline: '2027-01-12T03:59:59.000Z',
      openedAt: '2027-01-02T13:00:00.000Z',
      documentationStatus: 'pending',
      coverageApplied: null,
      ...change,
    },
  })
  const run = async (order: string) =>
    runChargebackNotice(await jobReq(), gateway(), { order }, disputes)
  /** A order contestada, com os casos dela: o número, ou o número e o status do caso na order. */
  const disputed = (
    orderId: string,
    caseIds: (string | [string, string])[] = ['111'],
    unread = 0,
  ) =>
    payments.set(orderId, {
      ...payments.get(orderId),
      status: 'charged_back',
      status_detail: 'in_process',
      chargebacks: caseIds.map((item) =>
        typeof item === 'string' ? { caseId: item } : { caseId: item[0], status: item[1] },
      ),
      ...(unread ? { chargebacksUnread: unread } : {}),
    })
  // O caso resolvido: a decisão na API de contestações e o status dele na order, que dizem o mesmo.
  const won = () => open({ documentationStatus: 'valid', coverageApplied: true })
  const lost = () => open({ documentationStatus: 'invalid', coverageApplied: false })
  const readTx = (id: number) =>
    payload.findByID({ collection: 'transactions', id, depth: 0, overrideAccess: true })
  const readOrder = (id: number) =>
    payload.findByID({ collection: 'orders', id, depth: 0, overrideAccess: true })

  beforeEach(() => {
    cases = new Map()
    caseCalls = 0
  })

  test('aberta: marca, guarda o caso com o prazo e manda o prazo e as provas, uma vez só', async () => {
    const orderId = nextOrder()
    const { tx, order } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open())
    await run(orderId)
    const ids = { order, transaction: tx.id, payment: orderId }
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'contestado', ...ids },
      {
        kind: 'contestacao-prazo',
        ...ids,
        chargebackCase: '111',
        deadline: '2027-01-12T03:59:59.000Z',
      },
    ])
    expect((await readTx(tx.id)).chargebackCases).toEqual([
      {
        caseId: '111',
        deadline: '2027-01-12T03:59:59.000Z',
        deadlineCounted: false,
        documentationStatus: 'pending',
        outcome: 'aberta',
      },
    ])
    const marked = await readOrder(order)
    expect(marked).toMatchObject({ paymentIssue: 'contestado', chargebackOutcome: 'aberta' })
    // A tarefa já leu os casos: a contestação que ela gravou não a põe na fila de novo.
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([])

    // A mesma leitura de novo (o aviso repetido, a documentação em análise): nada novo.
    cases.set('111', open({ documentationStatus: 'review_pending' }))
    await run(orderId)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(2)
    expect((await readTx(tx.id)).chargebackCases).toMatchObject([
      { documentationStatus: 'review_pending', outcome: 'aberta' },
    ])
  })

  test.each([
    [
      'ganha',
      { documentationStatus: 'valid', coverageApplied: true },
      'reimbursed',
      'contestacao-ganha',
    ],
    [
      'perdida',
      { documentationStatus: 'invalid', coverageApplied: false },
      'settled',
      'contestacao-perdida',
    ],
  ] as const)(
    '%s: o e-mail de quem ganhou e o resultado no pedido',
    async (outcome, change, status, kind) => {
      const orderId = nextOrder()
      const { tx, order } = await paidOrder(orderId)
      disputed(orderId)
      cases.set('111', open())
      await run(orderId)
      disputed(orderId, [['111', status]])
      cases.set('111', open(change))
      await run(orderId)
      await run(orderId)
      const alerts = await queuedOwnerAlerts(payload)
      expect(alerts.map((a) => a.kind)).toEqual(['contestado', 'contestacao-prazo', kind])
      expect(alerts[2]).toEqual({
        kind,
        order,
        transaction: tx.id,
        payment: orderId,
        chargebackCase: '111',
      })
      expect((await readOrder(order)).chargebackOutcome).toBe(outcome)
    },
  )

  test('sem o prazo do Mercado Pago: 7 dias corridos da abertura, e o e-mail diz que foi contado', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open({ deadline: null }))
    await run(orderId)
    expect((await queuedOwnerAlerts(payload))[1]).toMatchObject({
      kind: 'contestacao-prazo',
      deadline: '2027-01-09T13:00:00.000Z',
      deadlineCounted: true,
    })
    expect((await readTx(tx.id)).chargebackCases).toMatchObject([
      { deadline: '2027-01-09T13:00:00.000Z', deadlineCounted: true },
    ])
  })

  test('dois casos, um perdido: o pedido fica "perdida" mesmo com o outro ganho', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [
      ['111', 'reimbursed'],
      ['222', 'settled'],
    ])
    cases.set('111', won())
    cases.set('222', lost())
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('perdida')
  })

  test('a API de contestações fora: a marca fica, o caso não, e a fila tenta de novo', async () => {
    const orderId = nextOrder()
    const { tx, order } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', { ok: false, reason: 'unavailable' })
    await expect(run(orderId)).rejects.toThrow('Contestação: caso não lido: tentar de novo')
    expect((await readOrder(order)).paymentIssue).toBe('contestado')
    expect((await readTx(tx.id)).chargebackCases ?? null).toBeNull()
    cases.set('111', open())
    await run(orderId)
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toEqual([
      'contestado',
      'contestacao-prazo',
    ])
  })

  test('caso que a order lista e a API não acha: conta como aberto, erro no log, e a fila tenta de novo', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { tx, order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed'], '333'])
    cases.set('111', won())
    await expect(run(orderId)).rejects.toThrow('Contestação: caso não lido: tentar de novo')
    expect(error).toHaveBeenCalledWith({
      msg: 'Contestação: caso que o Mercado Pago não achou',
      paymentId: orderId,
      chargebackCase: '333',
    })
    // O caso lido fica guardado; o pedido não vira "ganha" com o outro sem resposta.
    expect((await readTx(tx.id)).chargebackCases).toMatchObject([
      { caseId: '111', outcome: 'ganha' },
    ])
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
  })

  test('um caso fora do formato na order: conta como não lido, com erro no log', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']], 1)
    cases.set('111', won())
    await expect(run(orderId)).rejects.toThrow('Contestação: caso não lido: tentar de novo')
    expect(error).toHaveBeenCalledWith({
      msg: 'Contestação: caso fora do formato, ou com dois status, na order',
      paymentId: orderId,
      count: 1,
    })
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
  })

  test('um caso já decidido que falha numa leitura fica com o resultado dele', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']])
    cases.set('111', won())
    await run(orderId)
    cases.set('111', { ok: false, reason: 'unavailable' })
    await expect(run(orderId)).rejects.toThrow('Contestação: caso não lido: tentar de novo')
    expect((await readOrder(order)).chargebackOutcome).toBe('ganha')
  })

  test('um caso já decidido que o Mercado Pago deixa de achar: erro no log, sem repetir', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']])
    cases.set('111', won())
    await run(orderId)
    cases.set('111', { ok: false, reason: 'not-found' })
    // Numa tentativa do meio da fila: sem repetir, o erro tem de sair nesta.
    await runChargebackNotice(
      tryRequest(await jobReq(), { retried: true }),
      gateway(),
      { order: orderId },
      disputes,
    )
    expect(error).toHaveBeenCalledWith({
      msg: 'Contestação: caso que o Mercado Pago não achou',
      paymentId: orderId,
      chargebackCase: '111',
    })
    expect((await readOrder(order)).chargebackOutcome).toBe('ganha')
  })

  test('todos os casos fora do formato: conta como não lido, não como "sem o caso"', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [], 2)
    await expect(run(orderId)).rejects.toThrow('Contestação: caso não lido: tentar de novo')
    expect(error).toHaveBeenCalledWith({
      msg: 'Contestação: caso fora do formato, ou com dois status, na order',
      paymentId: orderId,
      count: 2,
    })
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
  })

  test('outra rodada gravando o pedido ao mesmo tempo: o resultado desta espera e vale depois', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open())
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
    // A outra rodada grava "ganha" no pedido e ainda não terminou.
    const other = await payload.db.beginTransaction()
    await payload.db.updateOne({
      collection: 'orders',
      id: order,
      data: { chargebackOutcome: 'ganha' },
      req: { transactionID: other! } as never,
    })
    disputed(orderId, ['111', '222'])
    cases.set('222', open())
    const reading = run(orderId)
    // Sem esperar a trava, a leitura termina antes: a corrida é a do defeito.
    await Promise.race([reading, waitForLockWait().catch(() => undefined)])
    await payload.db.commitTransaction(other!)
    await reading
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
  })

  test('o pedido segue o resultado dos casos guardados, também sem caso novo', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']])
    cases.set('111', won())
    await run(orderId)
    // O pedido ficou com outro resultado (uma rodada que falhou no meio): a leitura acerta.
    await payload.db.updateOne({
      collection: 'orders',
      id: order,
      data: { chargebackOutcome: 'aberta' },
    })
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('ganha')
  })

  test('o prazo contado depois, quando a abertura aparece, fica dito como contado', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open({ deadline: null, openedAt: null }))
    await run(orderId)
    cases.set('111', open({ deadline: null, documentationStatus: 'review_pending' }))
    await run(orderId)
    expect((await readTx(tx.id)).chargebackCases).toMatchObject([
      { deadline: '2027-01-09T13:00:00.000Z', deadlineCounted: true },
    ])
  })

  test('contestação sem o caso na order: a fila tenta de novo, sem perguntar à API', async () => {
    const orderId = nextOrder()
    await paidOrder(orderId)
    disputed(orderId, [])
    await expect(run(orderId)).rejects.toThrow('Contestação: sem o caso na order: tentar de novo')
    expect(caseCalls).toBe(0)
  })

  test('sem o prazo nem a abertura: nenhuma data inventada, e o e-mail manda conferir no painel', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open({ deadline: null, openedAt: null }))
    await run(orderId)
    const alert = (await queuedOwnerAlerts(payload))[1]
    expect(alert).toMatchObject({ kind: 'contestacao-prazo', deadlineUnknown: true })
    expect(alert).not.toHaveProperty('deadline')
    expect((await readTx(tx.id)).chargebackCases).toMatchObject([
      { deadline: null, deadlineCounted: false },
    ])
  })

  test('documentação revisada com a contestação ainda em processo na order: segue aberta, sem e-mail de resultado', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', won())
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toEqual([
      'contestado',
      'contestacao-prazo',
    ])
  })

  test('o resultado da API não bate com o status do caso na order: segue aberta, com erro no log', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'settled']])
    cases.set('111', won())
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
    expect(error).toHaveBeenCalledWith({
      msg: 'Contestação: o status do caso na order não confirma o resultado da API',
      paymentId: orderId,
      chargebackCase: '111',
    })
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toContain(
      'contestacao-sem-resultado',
    )
  })

  test('caso em processo e caso decidido na order: nenhum erro de resultado no log', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    await paidOrder(orderId)
    disputed(orderId, [
      ['111', 'in_process'],
      ['222', 'reimbursed'],
    ])
    cases.set('111', won())
    cases.set('222', won())
    await run(orderId)
    expect(caseCalls).toBeGreaterThan(0)
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('não confirma o resultado') }),
    )
  })

  test('status na order que a loja não conhece: segue aberta, com erro no log a cada leitura', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'algo_novo']])
    cases.set('111', won())
    await run(orderId)
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('aberta')
    const mismatch = error.mock.calls.filter(([fields]) =>
      JSON.stringify(fields).includes('não confirma o resultado'),
    )
    expect(mismatch).toHaveLength(2)
    // O dono recebe o e-mail uma vez por caso, com o número da contestação.
    const alerts = await queuedOwnerAlerts(payload)
    // Sem o e-mail de prazo junto: os dois se contradiriam.
    expect(alerts.map((a) => a.kind)).toEqual(['contestado', 'contestacao-sem-resultado'])
    expect(alerts[1]).toMatchObject({ order, chargebackCase: '111' })
  })

  test('tentativa sem pedido com o caso sem resultado: nenhum e-mail de resultado', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const orderId = nextOrder()
    const tx = await pendingAttempt(orderId)
    payments.set(orderId, {
      id: orderId,
      transaction_amount: 50,
      currency_id: 'BRL',
      external_reference: tx.mercadopago!.reference!,
    })
    disputed(orderId, [['111', 'algo_novo']])
    cases.set('111', won())
    await run(orderId).catch(() => undefined)
    expect((await readTx(tx.id)).status).not.toBe('succeeded')
    // O caso foi lido e o desencontro, registrado: só o e-mail fica de fora.
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('não confirma o resultado') }),
    )
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).not.toContain(
      'contestacao-sem-resultado',
    )
  })

  test('o caso já decidido não repete o erro de resultado no log', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']])
    cases.set('111', won())
    await run(orderId)
    const error = vi.spyOn(payload.logger, 'error')
    cases.set('111', open({ documentationStatus: 'valid', coverageApplied: null }))
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('ganha')
    expect(error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining('não confirma o resultado') }),
    )
  })

  test('a conferência periódica põe de novo na fila, uma vez por dia, a contestação em aberto; a decidida, não', async () => {
    const openId = nextOrder()
    const decidedId = nextOrder()
    const { tx: openTx } = await paidOrder(openId)
    const { tx: decidedTx } = await paidOrder(decidedId)
    disputed(openId, ['111'])
    cases.set('111', open())
    await run(openId)
    disputed(decidedId, [['222', 'reimbursed']])
    cases.set('222', won())
    await run(decidedId)
    const scope = { id: { in: [openTx.id, decidedTx.id] } }
    const reread = () => queued(CHARGEBACK_NOTICE_TASK)
    expect(await reread()).toEqual([])

    await runPaymentCheck(await jobReq(), gateway(), { scope })
    expect(await reread()).toEqual([{ order: openId }])
    // A mesma rodada no mesmo dia não põe outra.
    await runPaymentCheck(await jobReq(), gateway(), { scope })
    expect(await reread()).toEqual([{ order: openId }])
  })

  test('a releitura diária que falha não para a conferência: erro no log, e os grupos seguem', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    const error = vi.spyOn(payload.logger, 'error')
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (JSON.stringify(args.where ?? {}).includes('chargebackOutcome'))
        throw new Error('banco fora')
      return find(args)
    }) as typeof find)
    const result = await runPaymentCheck(await jobReq(), gateway(), {
      scope: { id: { equals: tx.id } },
    })
    expect(result.checked).toBe(1)
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'Contestação: falha na releitura diária' }),
    )
  })

  test('a contestação em aberto de um pedido de mais de 400 dias não volta à fila', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    disputed(orderId, ['333'])
    cases.set('333', open())
    await run(orderId)
    const later = Date.now() + 401 * 24 * 60 * 60_000
    await runPaymentCheck(await jobReq(), gateway(), {
      scope: { id: { equals: tx.id } },
      now: later,
    })
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([])
  })

  test('um caso decidido não volta a aberto por uma leitura atrasada', async () => {
    const orderId = nextOrder()
    const { order } = await paidOrder(orderId)
    disputed(orderId, [['111', 'reimbursed']])
    cases.set('111', won())
    await run(orderId)
    cases.set('111', open())
    await run(orderId)
    expect((await readOrder(order)).chargebackOutcome).toBe('ganha')
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toEqual([
      'contestado',
      'contestacao-ganha',
    ])
  })

  test('duas leituras ao mesmo tempo: a que gravou depois tenta de novo, e o prazo sai uma vez', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    disputed(orderId)
    cases.set('111', open())
    let nested = false
    const racing = (): DisputesClient => ({
      ...disputes(),
      async chargeback(id) {
        // Enquanto esta rodada lê o caso, outra rodada inteira lê e grava.
        if (!nested) {
          nested = true
          await runChargebackNotice(await jobReq(), gateway(), { order: orderId }, disputes)
        }
        return disputes().chargeback(id)
      },
    })
    await expect(
      runChargebackNotice(await jobReq(), gateway(), { order: orderId }, racing),
    ).rejects.toThrow('Contestação: os casos mudaram durante a leitura: tentar de novo')
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toEqual([
      'contestado',
      'contestacao-prazo',
    ])
    expect((await readTx(tx.id)).chargebackCases).toHaveLength(1)
  })

  test('a leitura que falha de vez: erro no log e o e-mail para conferir o prazo no painel', async () => {
    const task = (payload.config.jobs.tasks ?? []).find((t) => t.slug === CHARGEBACK_NOTICE_TASK)!
    const error = vi.spyOn(payload.logger, 'error')
    const order = nextOrder()
    const args = (totalTried: number) => ({
      input: { order },
      job: {} as never,
      req: {} as never,
      taskStatus: { totalTried } as never,
    })
    await task.onFail!({ ...args(4), req: await jobReq() })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    await task.onFail!({ ...args(5), req: await jobReq() })
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: contestação do Mercado Pago não lida: conferir o prazo no painel',
      paymentId: order,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'contestacao-sem-prazo', payment: order },
    ])
    // Outra tarefa da mesma order que falha de vez: o e-mail não sai de novo.
    await task.onFail!({ ...args(5), req: await jobReq() })
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('a contestação vista por outro caminho (o aviso de order) põe a leitura dos casos na fila', async () => {
    const orderId = nextOrder()
    await paidOrder(orderId)
    disputed(orderId)
    await notify(orderId)
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([{ order: orderId }])
  })

  test.each([
    [45_000, 'contestacao-prazo'],
    [45_001, 'contestacao-prazo-nota'],
  ] as const)('compra de %i centavos: %s', (amount, kind) => {
    expect(openedAlertOf(amount)).toBe(kind)
  })
})

describe('alerta de fraude (F1, F7)', () => {
  /** O aviso "Alertas de fraude" como no exemplo da documentação (números no formato antigo). */
  const fraudBody = (notification: string, payment: unknown) => ({
    action: 'Created',
    api_version: 'v1',
    data: { description: 'desc', merchant_order: 45679012, payment_id: payment, site_id: 'MLB' },
    id: notification,
    live_mode: true,
    type: 'stop_delivery_op_wh',
    version: 1,
  })
  const fraud = (notification: string, payment: unknown, opts: Partial<NotifyOptions> = {}) =>
    notify(notification, {
      type: 'stop_delivery_op_wh',
      body: fraudBody(notification, payment),
      ...opts,
    })

  test('vai para a fila antes do 200, uma vez por alerta; outro pagamento com o mesmo id entra à parte', async () => {
    const notification = nextNumber()
    const res = await fraud(notification, 123454321)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true, result: 'queued' })
    expect(getCalls).toBe(0)
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([{ notification, payment: '123454321' }])

    // O mesmo alerta de novo (outra assinatura): não entra outra vez.
    expect(await (await fraud(notification, 123454321)).json()).toEqual({
      received: true,
      result: 'already-queued',
    })
    // Um corpo com outro pagamento não cala o verdadeiro, nem é calado por ele.
    await fraud(notification, 555)
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([
      { notification, payment: '123454321' },
      { notification, payment: '555' },
    ])
  })

  test.each([
    ['texto', 'abc<script>'],
    ['número quebrado', 12.5],
    ['sem o número', undefined],
  ])('número do pagamento %s: entra sem ele', async (_, payment) => {
    const notification = nextNumber()
    expect((await fraud(notification, payment)).status).toBe(200)
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([{ notification }])
  })

  test('sem `data.id` no endereço: vale o `id` do corpo, com o formato conferido', async () => {
    const notification = nextNumber()
    expect((await fraud(notification, 1, { noDataId: true })).status).toBe(200)
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([{ notification, payment: '1' }])
  })

  test('sem um id legível: 400 e erro no log', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notify('x', {
      noDataId: true,
      type: 'stop_delivery_op_wh',
      body: fraudBody('id com espaço', 1),
    })
    expect(res.status).toBe(400)
    expect(error).toHaveBeenCalledWith({
      msg: 'Webhook do Mercado Pago: alerta de fraude sem o id',
    })
  })

  test('a fila não grava: 500 e o erro no log só com os números', async () => {
    const notification = nextNumber()
    vi.spyOn(payload.jobs, 'queue').mockRejectedValueOnce(new Error('banco fora: cpf 123'))
    const error = vi.spyOn(payload.logger, 'error')
    const res = await fraud(notification, 42)
    expect(res.status).toBe(500)
    const logged = error.mock.calls.map(([entry]) => entry as Record<string, unknown>)
    expect(logged).toEqual([
      {
        msg: 'ALERTA: alerta de fraude do Mercado Pago não gravado na fila',
        notification,
        payment: '42',
        errorName: 'Error',
        code: undefined,
      },
    ])
    // Desfeito junto: o reenvio conta como a 1ª vez.
    expect((await fraud(notification, 42)).status).toBe(200)
    expect(await queued(FRAUD_ALERT_TASK)).toHaveLength(1)
  })
})

describe('a tarefa do alerta de fraude (F6, F7)', () => {
  /** O pagamento no formato antigo, como a API o responde: a referência da tentativa, ou a falha. */
  let references: Map<string, Lookup<string | null>>
  let referenceCalls: number
  const disputes = (): DisputesClient => ({
    async paymentReference(id) {
      referenceCalls++
      return references.get(id) ?? { ok: false, reason: 'not-found' }
    },
    async chargeback() {
      throw new Error('não usado aqui')
    },
  })
  const run = async (input: FraudAlertInput) => runFraudAlert(await jobReq(), disputes(), input)
  const readTx = (id: number) =>
    payload.findByID({ collection: 'transactions', id, depth: 0, overrideAccess: true })
  const readOrder = (id: number) =>
    payload.findByID({ collection: 'orders', id, depth: 0, overrideAccess: true })

  beforeEach(() => {
    references = new Map()
    referenceCalls = 0
  })

  test('falha do banco no meio: a fila tenta de novo, e a referência da tentativa não vai ao erro nem ao log', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    const reference = tx.mercadopago!.reference!
    const payment = nextNumber()
    references.set(payment, { ok: true, value: reference })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (args.collection === 'transactions') {
        throw new Error(`falha na consulta: params: ${reference}`)
      }
      return find(args)
    }) as typeof find)
    const failure = await run({ notification: nextNumber(), payment }).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe('Alerta de fraude não aplicado: tentar de novo')
    const logged = JSON.stringify([...error.mock.calls, ...warn.mock.calls])
    expect(logged).toContain('Alerta de fraude: falha ao aplicar')
    expect(logged).not.toContain(reference)
  })

  test('a falha numa tentativa do meio vai ao log como aviso; o erro fica para a última', async () => {
    const orderId = nextOrder()
    const { tx } = await paidOrder(orderId)
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation((async (args: Parameters<typeof find>[0]) => {
      if (args.collection === 'transactions') throw new Error('banco fora')
      return find(args)
    }) as typeof find)
    const { handler } = fraudAlertTask(disputes)
    const call = (handler as unknown as (args: unknown) => Promise<unknown>)({
      input: { notification: nextNumber(), payment },
      job: { log: [] },
      req: await jobReq(),
    })
    await expect(call).rejects.toThrow('Alerta de fraude não aplicado: tentar de novo')
    const failed = { msg: 'Alerta de fraude: falha ao aplicar' }
    expect(warn).toHaveBeenCalledWith(expect.objectContaining(failed))
    expect(error).not.toHaveBeenCalledWith(expect.objectContaining(failed))
  })

  test('pedido pago: marca o pedido e a tentativa e avisa o dono com os links, uma vez só', async () => {
    const orderId = nextOrder()
    const { tx, order } = await paidOrder(orderId)
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    const input: FraudAlertInput = { notification: nextNumber(), payment }
    await run(input)

    const marked = await readOrder(order)
    expect(marked.fraudAlertAt).toEqual(expect.any(String))
    expect((await readTx(tx.id)).fraudAlertAt).toBe(marked.fraudAlertAt)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      {
        kind: 'alerta-de-fraude',
        order,
        transaction: tx.id,
        payment,
        notification: input.notification,
      },
    ])

    // A fila que repete (a tarefa caiu depois de gravar): nada muda, nem sai outro aviso.
    await run(input)
    expect((await readOrder(order)).fraudAlertAt).toBe(marked.fraudAlertAt)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('outro alerta para o mesmo pagamento: a marca fica a 1ª, e sai o e-mail de novo alerta, uma vez por alerta', async () => {
    const { tx, order } = await paidOrder(nextOrder())
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    await run({ notification: nextNumber(), payment })
    const first = (await readOrder(order)).fraudAlertAt
    // O dono conferiu e liberou o pedido.
    await payload.db.updateOne({
      collection: 'orders',
      id: order,
      data: { fraudReleasedAt: new Date().toISOString() },
    })

    const again: FraudAlertInput = { notification: nextNumber(), payment }
    await run(again)
    await run(again)
    const after = await readOrder(order)
    expect(after.fraudAlertAt).toBe(first)
    expect(after.fraudReleasedAt).toEqual(expect.any(String))
    expect((await queuedOwnerAlerts(payload)).slice(1)).toEqual([
      {
        kind: 'alerta-de-fraude-depois-de-liberar',
        order,
        transaction: tx.id,
        payment,
        notification: again.notification,
      },
    ])
  })

  test('outro alerta antes de o dono liberar: o e-mail de novo alerta, "não envie"', async () => {
    const { tx, order } = await paidOrder(nextOrder())
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    await run({ notification: nextNumber(), payment })
    await run({ notification: nextNumber(), payment })
    expect((await queuedOwnerAlerts(payload)).map((a) => a.kind)).toEqual([
      'alerta-de-fraude',
      'alerta-de-fraude-de-novo',
    ])
    expect((await queuedOwnerAlerts(payload))[1]).toMatchObject({ order })
  })

  test('sem o pedido, a fila que repete não manda o e-mail de novo', async () => {
    const input: FraudAlertInput = { notification: nextNumber() }
    await run(input)
    await run(input)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('o alerta que chega antes da aprovação: a tentativa guarda a marca e o pedido nasce com ela', async () => {
    const orderId = nextOrder()
    const tx = await pendingAttempt(orderId)
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    const input: FraudAlertInput = { notification: nextNumber(), payment }
    await run(input)

    const attempt = await readTx(tx.id)
    expect(attempt.fraudAlertAt).toEqual(expect.any(String))
    expect(attempt.status).toBe('pending')
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'alerta-de-fraude', transaction: tx.id, payment, notification: input.notification },
    ])

    const order = await approveAttempt(tx, orderId)
    expect((await readOrder(order)).fraudAlertAt).toBe(attempt.fraudAlertAt)
  })

  test('o alerta que chega com a aprovação no meio: espera a trava e acha o pedido que ela criou', async () => {
    const orderId = nextOrder()
    const tx = await pendingAttempt(orderId)
    const payment = nextNumber()
    references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
    const create = payload.create.bind(payload)
    let alert: Promise<void> | undefined
    vi.spyOn(payload, 'create').mockImplementation((async (args: Parameters<typeof create>[0]) => {
      if (args.collection === 'orders' && !alert) {
        // A aprovação já tomou a linha da tentativa: o alerta sai agora e tem de esperar.
        alert = run({ notification: nextNumber(), payment })
        await waitForLockWait()
      }
      return create(args)
    }) as typeof create)
    const order = await approveAttempt(tx, orderId)
    await alert
    const attempt = await readTx(tx.id)
    expect(attempt.fraudAlertAt).toEqual(expect.any(String))
    expect((await readOrder(order)).fraudAlertAt).toBe(attempt.fraudAlertAt)
    expect((await queuedOwnerAlerts(payload)).at(-1)).toMatchObject({
      kind: 'alerta-de-fraude',
      order,
    })
  })

  test('o alerta e a aprovação ao mesmo tempo: o pedido fica com a marca, venha quem vier antes', async () => {
    for (let round = 0; round < 4; round++) {
      const orderId = nextOrder()
      const tx = await pendingAttempt(orderId)
      const payment = nextNumber()
      references.set(payment, { ok: true, value: tx.mercadopago!.reference! })
      const [order] = await Promise.all([
        approveAttempt(tx, orderId),
        run({ notification: nextNumber(), payment }),
      ])
      const attempt = await readTx(tx.id)
      expect(attempt.fraudAlertAt).toEqual(expect.any(String))
      expect((await readOrder(order)).fraudAlertAt).toBe(attempt.fraudAlertAt)
    }
  })

  test.each([
    ['o Mercado Pago não conhece o pagamento', { ok: false, reason: 'not-found' } as const],
    ['o pagamento sem referência', { ok: true, value: null } as const],
    ['a referência sem tentativa aqui', { ok: true, value: 'referencia-de-outra-loja' } as const],
  ])('%s: só o e-mail com os números, nada marcado', async (_, lookup) => {
    const payment = nextNumber()
    references.set(payment, lookup)
    const input: FraudAlertInput = { notification: nextNumber(), payment }
    await run(input)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'alerta-de-fraude-sem-pedido', notification: input.notification, payment },
    ])
  })

  test('sem o número do pagamento: o e-mail, sem ler o Mercado Pago', async () => {
    const input: FraudAlertInput = { notification: nextNumber() }
    await run(input)
    expect(referenceCalls).toBe(0)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'alerta-de-fraude-sem-pedido', notification: input.notification },
    ])
  })

  test('o Mercado Pago fora: lança, sem aviso nem marca (a fila tenta de novo)', async () => {
    const { tx } = await paidOrder(nextOrder())
    const payment = nextNumber()
    references.set(payment, { ok: false, reason: 'unavailable' })
    await expect(run({ notification: nextNumber(), payment })).rejects.toThrow(
      'Alerta de fraude não aplicado: tentar de novo',
    )
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    expect((await readTx(tx.id)).fraudAlertAt ?? null).toBeNull()
  })
})

describe('reclamação (R1)', () => {
  const claimBody = (id: unknown) => ({
    action: 'updated',
    api_version: 'v1',
    data: { id, resource: `/v1/claims/${id}` },
    id: '00000000-0000-0000-0000-000000000001',
    type: 'claim',
  })

  test('aviso ao dono com o número da reclamação, uma vez por reclamação; nada lido no Mercado Pago', async () => {
    const claim = nextNumber()
    const res = await notify(claim, { type: 'claim', body: claimBody(Number(claim)) })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true, result: 'queued' })
    await notify(claim, { type: 'claim', body: claimBody(Number(claim)) })
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'reclamacao', claim }])
    expect(getCalls).toBe(0)
  })

  test('o nome do painel (`topic_claims_integration_wh`) também', async () => {
    const claim = nextNumber()
    expect((await notify(claim, { type: 'topic_claims_integration_wh' })).status).toBe(200)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'reclamacao', claim }])
  })

  test('sem um número legível: 400 e erro no log, sem aviso', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const res = await notify('abc', { type: 'claim', body: claimBody('abc') })
    expect(res.status).toBe(400)
    expect(error).toHaveBeenCalledWith({ msg: 'Webhook do Mercado Pago: reclamação sem o número' })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})

describe('os 3 avisos como o "Simular notificação" do painel os mandou (T2)', () => {
  // Corpos e endereços medidos no PC em 02/01/2027, com a conta de teste; só os números mudam, para
  // cada teste ter o seu. A assinatura bateu com o `data.id` do endereço nos 3.
  const number = () => Number(nextNumber())
  const testBody = (id: string) => ({
    action: 'test.created',
    api_version: 'v1',
    application_id: '5201637717250993',
    date_created: '2021-11-01T02:02:02Z',
    id,
    live_mode: true,
    type: 'test',
    user_id: 2696902172,
    data: { id },
  })

  test('alerta de fraude: vai para a fila com o número do pagamento', async () => {
    const id = nextNumber()
    const payment = number()
    const res = await notify(id, {
      type: 'stop_delivery_op_wh',
      body: {
        action: 'Created',
        api_version: 'v1',
        data: {
          description: 'desc',
          merchant_order: 45679012,
          payment_id: payment,
          site_id: 'MLA',
        },
        date_created: '2021-11-01T02:02:02-04:00',
        id,
        live_mode: true,
        type: 'stop_delivery_op_wh',
        user_id: 2696902172,
        version: 1,
      },
    })
    expect(res.status).toBe(200)
    expect(await queued(FRAUD_ALERT_TASK)).toEqual([{ notification: id, payment: String(payment) }])
  })

  test('reclamação: o tipo do endereço vale, e o número vai ao dono', async () => {
    const id = nextNumber()
    const res = await notify(id, { type: 'topic_claims_integration_wh', body: testBody(id) })
    expect(res.status).toBe(200)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'reclamacao', claim: id }])
  })

  test('contestação com o corpo de teste (sem a order): 400 e erro no log, nunca um 200 calado', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    const id = nextNumber()
    const res = await notify(id, { type: 'topic_chargebacks_wh', body: testBody(id) })
    expect(res.status).toBe(400)
    expect(error).toHaveBeenCalledWith({
      msg: 'Webhook do Mercado Pago: contestação sem o id da order',
    })
    expect(await queued(CHARGEBACK_NOTICE_TASK)).toEqual([])
  })
})
