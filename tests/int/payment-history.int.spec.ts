import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'
import { mercadoPagoAdapter } from '@/payments/mercadopago/adapter'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import { sourceContext, writeAttempt } from '@/payments/mercadopago/history'
import {
  closeNotFound,
  NOT_FOUND_IN_MP,
  settlePayment,
  updatePending,
} from '@/payments/mercadopago/settle'
import type { PaymentEvent, Transaction, User } from '@/payload-types'
import { idOf } from '@/lib/product/stock'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import {
  clearPaymentAlertMarks,
  clearPaymentJobs,
  queuedOwnerAlerts,
} from '../helpers/paymentQueue'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'
import { webhookRequest } from '../helpers/mercadopagoWebhook'

/**
 * Histórico do pagamento (P-1130, R27, D-0046): cada mudança da tentativa grava um evento só
 * de acréscimo (quando, de onde, status e detalhe do MP), na mesma transação do banco que a
 * mudança, sem nada pessoal. A tentativa guarda também as parcelas e a hora da aprovação.
 */
let payload: Payload
const startedAt = new Date()
const SECRET = 'segredo-de-teste-do-historico'
const savedSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
const PAYER_EMAIL = 'pagador-historico@exemplo.com.br'
let payments: Map<string, Partial<PaymentResponse>>

const gateway = (): MercadoPagoGateway => ({
  async createPayment() {
    throw new Error('não usado aqui')
  },
  async getPayment(id) {
    const p = payments.get(id)
    if (!p) throw Object.assign(new Error('not found'), { status: 404 })
    return p as PaymentResponse
  },
  // Só o pagamento da loja no ar confere a conta (account.ts): aqui, nunca.
  async getAccount() {
    throw new Error('não usado aqui')
  },
  async cancelPayment() {
    throw new Error('não usado aqui')
  },
  async searchPayments() {
    throw new Error('não usado aqui')
  },
})
const handler = mercadoPagoAdapter({ gateway }).endpoints!.find(
  (e) => e.path === '/webhooks',
)!.handler
const notify = async (paymentId: string) =>
  handler(await webhookRequest(payload, paymentId, { secret: SECRET }))

let seq = 0
const nextId = () => `ORDTSTHIST${Date.now()}${String(++seq).padStart(3, '0')}`

let productID: number
let admin: User
let customer: User

/** Tentativa pendente como o initiatePayment a deixa, e a order dela no MP. */
async function pending(
  paymentId: string | undefined,
  opts: { mp?: Partial<PaymentResponse>; status?: Transaction['status'] } = {},
) {
  const cart = await payload.create({
    collection: 'carts',
    data: { items: [{ product: productID, quantity: 1 }], currency: 'BRL' },
  })
  const reference = crypto.randomUUID()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customerEmail: PAYER_EMAIL,
      amount: 5000,
      currency: 'BRL',
      cart: cart.id,
      items: [{ product: productID, quantity: 1, title: 'Guia de miçangas', unitPrice: 5000 }],
      paymentMethod: 'mercadopago',
      status: opts.status ?? 'pending',
      mercadopago: { reference, ...(paymentId ? { paymentId } : {}) },
      contact: { name: 'Maria da Silva', phone: '11987654321', cpf: '52998224725' },
    },
  })
  const id = paymentId ?? nextId()
  payments.set(id, {
    id,
    status: 'approved',
    status_detail: 'accredited',
    transaction_amount: 50,
    currency_id: 'BRL',
    external_reference: reference,
    payment_method_id: 'master',
    installments: 3,
    date_last_updated: '2026-12-11T09:12:24.943Z',
    ...opts.mp,
  })
  return { tx, paymentId: id, reference }
}

/** Os eventos da tentativa, do mais velho ao mais novo, só com o que o teste confere. */
async function historyOf(txID: number) {
  const { docs } = await payload.find({
    collection: 'paymentEvents',
    depth: 0,
    pagination: false,
    sort: ['createdAt', 'id'],
    where: { transaction: { equals: txID } },
  })
  return docs.map(({ source, status, mpStatus, statusDetail, paymentId }) => ({
    source,
    status,
    ...(mpStatus ? { mpStatus } : {}),
    ...(statusDetail ? { statusDetail } : {}),
    ...(paymentId ? { paymentId } : {}),
  }))
}
const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })

beforeAll(async () => {
  payload = await getPayload({ config })
  productID = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image: await fakeMedia(payload) }],
        title: 'Guia de miçangas',
        slug: `guia-historico-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 50,
        priceInBRLEnabled: true,
        priceInBRL: 5000,
      },
    })
  ).id
  admin = await payload.create({
    collection: 'users',
    data: {
      email: `admin-historico-${Date.now()}@exemplo.com.br`,
      password: 'senha-forte-de-teste-1',
      roles: ['admin'],
    },
  })
  customer = await payload.create({
    collection: 'users',
    data: {
      email: `cliente-historico-${Date.now()}@exemplo.com.br`,
      password: 'senha-forte-de-teste-1',
      roles: ['customer'],
    },
  })
})
beforeEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRET
  payments = new Map()
})
afterEach(() => {
  process.env.MERCADOPAGO_WEBHOOK_SECRET = savedSecret
  vi.restoreAllMocks()
})
afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
  // As liquidações desfeitas daqui, com a aprovação de dias atrás, avisam o dono uma vez por
  // pagamento: a contagem não fica para a rodada seguinte.
  await clearPaymentAlertMarks(payload)
})

describe('cada mudança da tentativa vira um evento', () => {
  test('a criação: o 1º evento, com a origem de quem criou', async () => {
    const req = await createLocalReq({ context: sourceContext('pagamento') }, payload)
    const { tx } = await pending(undefined)
    const created = await payload.create({
      collection: 'transactions',
      data: { amount: 100, currency: 'BRL', paymentMethod: 'mercadopago', status: 'pending' },
      req,
    })
    expect(await historyOf(created.id)).toEqual([{ source: 'pagamento', status: 'pending' }])
    // Sem origem e sem admin (seed, script): `sistema`.
    expect(await historyOf(tx.id)).toEqual([{ source: 'sistema', status: 'pending' }])
  })

  test('aprovado pelo webhook: o evento da liquidação, e as parcelas e a hora da aprovação na tentativa', async () => {
    const { tx, paymentId } = await pending(nextId())
    expect(await (await notify(paymentId)).json()).toMatchObject({ result: 'order-created' })
    expect(await historyOf(tx.id)).toEqual([
      { source: 'sistema', status: 'pending', paymentId },
      {
        source: 'webhook',
        status: 'succeeded',
        mpStatus: 'approved',
        statusDetail: 'accredited',
        paymentId,
      },
    ])
    const saved = await reload(tx.id)
    expect(saved.mercadopago).toMatchObject({ installments: 3 })
    expect(new Date(saved.mercadopago!.approvedAt!).toISOString()).toBe('2026-12-11T09:12:24.943Z')
  })

  test('aprovado sem a hora do MP: a hora da aprovação fica vazia (nunca a da liquidação)', async () => {
    const { tx, paymentId } = await pending(nextId(), { mp: { date_last_updated: undefined } })
    await notify(paymentId)
    const saved = await reload(tx.id)
    expect(saved.status).toBe('succeeded')
    expect(saved.mercadopago?.approvedAt ?? null).toBeNull()
  })

  test('recusado: o evento do fechamento, com o status e o detalhe do MP', async () => {
    const { tx, paymentId } = await pending(nextId(), {
      mp: { status: 'rejected', status_detail: 'cc_rejected_insufficient_amount' },
    })
    await notify(paymentId)
    expect((await historyOf(tx.id)).at(-1)).toEqual({
      source: 'webhook',
      status: 'failed',
      mpStatus: 'rejected',
      statusDetail: 'cc_rejected_insufficient_amount',
      paymentId,
    })
    expect((await reload(tx.id)).mercadopago?.approvedAt).toBeFalsy()
  })

  test('webhook repetido ou pagamento ainda pendente: nada gravado, nenhum evento', async () => {
    const { tx, paymentId } = await pending(nextId())
    await notify(paymentId)
    await notify(paymentId)
    expect(await historyOf(tx.id)).toHaveLength(2)

    const other = await pending(nextId(), { mp: { status: 'in_process', status_detail: 'x' } })
    await notify(other.paymentId)
    expect(await historyOf(other.tx.id)).toHaveLength(1)
  })

  test('achada pela referência (a resposta do MP se perdeu): o evento grava o id do pagamento', async () => {
    const { tx, paymentId } = await pending(undefined, {
      mp: { status: 'in_process', status_detail: 'pending_review_manual' },
    })
    await notify(paymentId)
    expect((await historyOf(tx.id)).at(-1)).toEqual({
      source: 'webhook',
      status: 'pending',
      mpStatus: 'in_process',
      statusDetail: 'pending_review_manual',
      paymentId,
    })
  })

  test('fechada porque a busca no MP voltou vazia: o evento com o motivo próprio', async () => {
    const { tx } = await pending(undefined)
    const req = await createLocalReq({ context: sourceContext('estado') }, payload)
    expect(await closeNotFound(req, tx.id, 'estado da compra')).toBe(true)
    expect((await historyOf(tx.id)).at(-1)).toEqual({
      source: 'estado',
      status: 'failed',
      statusDetail: NOT_FOUND_IN_MP,
    })
  })

  test('gravação pela API do Payload: o nome dos campos mudados (nunca o valor); salvar sem mudar nada não grava', async () => {
    const { tx } = await pending(nextId())
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { status: 'pending' },
    })
    expect(await historyOf(tx.id)).toHaveLength(1)

    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { status: 'cancelled' },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { amount: 100, mercadopago: { ...tx.mercadopago, statusDetail: 'a mão' } },
    })
    await payload.update({
      collection: 'transactions',
      id: tx.id,
      data: { customerEmail: 'outro@exemplo.com.br' },
    })
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(
      docs.slice(1).map(({ source, status, changes }) => ({ source, status, changes })),
    ).toEqual([
      { source: 'sistema', status: 'cancelled', changes: 'status' },
      { source: 'sistema', status: 'cancelled', changes: 'amount, mercadopago.statusDetail' },
      { source: 'sistema', status: 'cancelled', changes: 'customerEmail' },
    ])
    expect(JSON.stringify(docs)).not.toContain('outro@exemplo.com.br')
  })

  test('a gravação direta (liquidação, fechamento) leva o nome dos campos gravados', async () => {
    const { tx, paymentId } = await pending(nextId(), {
      mp: { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
    })
    await notify(paymentId)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(docs.at(-1)?.changes).toBe('mercadopago.statusDetail, status')
    expect(docs[0]?.changes ?? null).toBeNull()
  })

  test('campo sem valor na gravação direta não entra como gravado (o banco o pula)', async () => {
    const { tx } = await pending(nextId())
    const req = await createLocalReq({ context: sourceContext('webhook') }, payload)
    await writeAttempt(
      req,
      { id: { equals: tx.id } },
      { status: undefined, mercadopago: { statusDetail: 'x', paymentMethodId: undefined } },
    )
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      sort: ['createdAt', 'id'],
      where: { transaction: { equals: tx.id } },
    })
    expect(docs.at(-1)?.changes).toBe('mercadopago.statusDetail')
    expect(await reload(tx.id)).toMatchObject({ status: 'pending' })
  })

  test('Pix criado sem código (P-1106): a resposta sem o meio não apaga o `pix` gravado na criação', async () => {
    const { tx } = await pending(undefined)
    const req = await createLocalReq({ context: sourceContext('pagamento') }, payload)
    // Como o initiatePayment grava a tentativa nova: o meio pedido já na criação.
    await writeAttempt(req, { id: { equals: tx.id } }, { mercadopago: { paymentMethodId: 'pix' } })
    // A order `processing` "sem informações": sem o meio, gravada como a resposta da criação.
    const paymentId = nextId()
    await updatePending(
      req,
      tx.id,
      { mercadopago: { paymentId, paymentMethodId: undefined, statusDetail: 'in_process' } },
      'in_process',
    )
    expect((await reload(tx.id)).mercadopago).toMatchObject({
      paymentId,
      paymentMethodId: 'pix',
      statusDetail: 'in_process',
    })
  })
})

describe('o total pago (P-1125)', () => {
  beforeEach(() => clearPaymentJobs(payload))
  /** Os avisos de total pago diferente na fila (escolha do dono, 17/12/2026). */
  const paidAlerts = async () =>
    (await queuedOwnerAlerts(payload)).filter((a) => a.kind === 'total-pago-diferente')

  test('igual ao da tentativa: gravado, sem alerta', async () => {
    const { tx, paymentId } = await pending(nextId(), { mp: { total_paid_amount: 50 } })
    const error = vi.spyOn(payload.logger, 'error')
    await notify(paymentId)
    expect((await reload(tx.id)).mercadopago?.paidAmount).toBe(5000)
    expect(error).not.toHaveBeenCalled()
    expect(await paidAlerts()).toEqual([])
  })

  test('diferente do da tentativa (juros ou arredondamento): gravado, liquidado e o alerta só com ids e valores', async () => {
    const { tx, paymentId, reference } = await pending(nextId(), {
      mp: { total_paid_amount: 53.37 },
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(paymentId)).json()).toMatchObject({ result: 'order-created' })
    expect((await reload(tx.id)).mercadopago?.paidAmount).toBe(5337)
    expect(error.mock.calls.map(([entry]) => entry)).toEqual([
      {
        msg: 'Total pago no Mercado Pago diferente do valor da tentativa: conferir',
        transactionID: tx.id,
        paymentId,
        paidCents: 5337,
        amountCents: 5000,
      },
    ])
    expect(JSON.stringify(error.mock.calls)).not.toContain(reference)
    // E o aviso ao dono por e-mail, uma vez, com o pedido, a tentativa e o pagamento.
    const order = (await reload(tx.id)).order
    expect(await paidAlerts()).toEqual([
      {
        kind: 'total-pago-diferente',
        order,
        transaction: tx.id,
        payment: paymentId,
        amount: 5000,
        paid: 5337,
      },
    ])
    await notify(paymentId)
    expect(await paidAlerts()).toHaveLength(1)
  })

  test('pedido já criado para a tentativa (gravação antiga a devolveu a pendente): só corrige a tentativa, com o total pago, o alerta e o evento', async () => {
    const { tx, paymentId } = await pending(nextId(), { mp: { total_paid_amount: 50.01 } })
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: idOf(tx.cart)! } },
      data: { purchasedAt: new Date().toISOString() },
    })
    const order = await payload.create({
      collection: 'orders',
      data: {
        amount: 5000,
        currency: 'BRL',
        customerEmail: PAYER_EMAIL,
        status: 'processing',
        transactions: [tx.id],
      },
    })
    const error = vi.spyOn(payload.logger, 'error')
    expect(await (await notify(paymentId)).json()).toMatchObject({ result: 'already-settled' })
    expect(await reload(tx.id)).toMatchObject({
      status: 'succeeded',
      order: order.id,
      mercadopago: { paidAmount: 5001 },
    })
    expect(error.mock.calls.map(([entry]) => (entry as { msg: string }).msg)).toEqual([
      'Total pago no Mercado Pago diferente do valor da tentativa: conferir',
    ])
    expect((await historyOf(tx.id)).at(-1)).toMatchObject({
      source: 'webhook',
      status: 'succeeded',
    })
    expect(await paidAlerts()).toEqual([
      {
        kind: 'total-pago-diferente',
        order: order.id,
        transaction: tx.id,
        payment: paymentId,
        amount: 5000,
        paid: 5001,
      },
    ])
  })

  test('sem o total pago na order: nada gravado, sem alerta', async () => {
    const { tx, paymentId } = await pending(nextId())
    const error = vi.spyOn(payload.logger, 'error')
    await notify(paymentId)
    expect((await reload(tx.id)).mercadopago?.paidAmount ?? null).toBeNull()
    expect(error).not.toHaveBeenCalled()
    expect(await paidAlerts()).toEqual([])
  })
})

describe('a mudança e o evento andam juntos', () => {
  const failEventOnce = () => {
    const create = payload.create.bind(payload)
    let failed = false
    vi.spyOn(payload, 'create').mockImplementation(((args: Parameters<typeof create>[0]) => {
      if (args.collection === 'paymentEvents' && !failed) {
        failed = true
        return Promise.reject(new Error('falha simulada ao gravar o evento'))
      }
      return create(args)
    }) as typeof create)
  }

  test('o evento falha: o fechamento é desfeito', async () => {
    const { tx, paymentId } = await pending(nextId(), {
      mp: { status: 'rejected', status_detail: 'cc_rejected_other_reason' },
    })
    failEventOnce()
    const req = await createLocalReq({ context: sourceContext('webhook') }, payload)
    await expect(settlePayment(req, payments.get(paymentId) as PaymentResponse)).rejects.toThrow(
      'falha simulada',
    )
    expect((await reload(tx.id)).status).toBe('pending')
    expect(await historyOf(tx.id)).toHaveLength(1)
  })

  test('o evento falha: a liquidação inteira é desfeita (sem pedido, tentativa pendente), e o alerta do total pago não sai', async () => {
    const { tx, paymentId } = await pending(nextId(), { mp: { total_paid_amount: 53.37 } })
    failEventOnce()
    const error = vi.spyOn(payload.logger, 'error')
    const req = await createLocalReq({ context: sourceContext('webhook') }, payload)
    await expect(settlePayment(req, payments.get(paymentId) as PaymentResponse)).rejects.toThrow(
      'falha simulada',
    )
    expect(await reload(tx.id)).toMatchObject({ status: 'pending' })
    expect((await reload(tx.id)).order).toBeFalsy()
    const { totalDocs } = await payload.count({
      collection: 'orders',
      where: { transactions: { equals: tx.id } },
    })
    expect(totalDocs).toBe(0)
    expect(JSON.stringify(error.mock.calls)).not.toContain('Total pago')
  })

  test('o commit falha: a liquidação é desfeita e o alerta do total pago não sai', async () => {
    await clearPaymentJobs(payload)
    const { tx, paymentId } = await pending(nextId(), { mp: { total_paid_amount: 53.37 } })
    vi.spyOn(payload.db, 'commitTransaction').mockRejectedValueOnce(
      new Error('falha simulada no commit'),
    )
    const error = vi.spyOn(payload.logger, 'error')
    const req = await createLocalReq({ context: sourceContext('webhook') }, payload)
    await expect(settlePayment(req, payments.get(paymentId) as PaymentResponse)).rejects.toThrow(
      'falha simulada no commit',
    )
    expect(await reload(tx.id)).toMatchObject({ status: 'pending' })
    expect(JSON.stringify(error.mock.calls)).not.toContain('Total pago')
    // O aviso por e-mail entrou na fila dentro da transação: some com ela.
    expect(
      (await queuedOwnerAlerts(payload)).filter((a) => a.kind === 'total-pago-diferente'),
    ).toEqual([])
  })
})

describe('nada pessoal e nada que abra a compra', () => {
  test('o evento não leva e-mail, nome, telefone, CPF nem a referência da tentativa', async () => {
    const { tx, paymentId, reference } = await pending(nextId())
    await notify(paymentId)
    const { docs } = await payload.find({
      collection: 'paymentEvents',
      depth: 0,
      where: { transaction: { equals: tx.id } },
    })
    const text = JSON.stringify(docs)
    for (const secret of [PAYER_EMAIL, 'Maria', '11987654321', '52998224725', reference]) {
      expect(text).not.toContain(secret)
    }
  })
})

describe('só de acréscimo', () => {
  test('só o admin lê; ninguém cria, muda nem apaga pela API', async () => {
    const { tx } = await pending(nextId())
    const [event] = (
      await payload.find({
        collection: 'paymentEvents',
        depth: 0,
        where: { transaction: { equals: tx.id } },
      })
    ).docs as [PaymentEvent]
    const asCustomer = { user: customer, overrideAccess: false }
    const asAdmin = { user: admin, overrideAccess: false }
    await expect(
      payload.find({ collection: 'paymentEvents', ...asCustomer }),
    ).rejects.toMatchObject({ status: 403 })
    expect(
      (await payload.findByID({ collection: 'paymentEvents', id: event.id, ...asAdmin })).id,
    ).toBe(event.id)
    await expect(
      payload.create({
        collection: 'paymentEvents',
        data: { transaction: tx.id, source: 'painel', status: 'succeeded' },
        ...asAdmin,
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      payload.update({
        collection: 'paymentEvents',
        id: event.id,
        data: { status: 'succeeded' },
        ...asAdmin,
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      payload.delete({ collection: 'paymentEvents', id: event.id, ...asAdmin }),
    ).rejects.toMatchObject({ status: 403 })
  })

  test('tentativa com histórico não pode ser apagada (guardado por 5 anos, D-0046)', async () => {
    const { tx } = await pending(nextId())
    await expect(payload.delete({ collection: 'transactions', id: tx.id })).rejects.toMatchObject({
      status: 409,
    })
    expect(await historyOf(tx.id)).toHaveLength(1)
    expect((await reload(tx.id)).id).toBe(tx.id)
  })
})

describe('id do pagamento único (P-1123)', () => {
  test('o banco recusa uma 2ª tentativa com o mesmo id do pagamento', async () => {
    const { paymentId } = await pending(nextId())
    // A recusa é a do índice único, não outra falha do ajudante (carrinho, produto).
    await expect(pending(paymentId)).rejects.toMatchObject({
      name: 'ValidationError',
      data: { errors: [expect.objectContaining({ path: 'mercadopago_payment_id' })] },
    })
  })
})
