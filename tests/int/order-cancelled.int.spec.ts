// @vitest-environment node
import { createLocalReq, handleEndpoints } from 'payload'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { checkoutStatusReader } from '@/lib/checkout/status'
import { orderSituation } from '@/lib/order/situation'
import { PAYMENT_ISSUES } from '@/lib/orderIssue'
import config from '@/payload.config'
import type { Transaction } from '@/payload-types'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'

import {
  APPROVED,
  buyer,
  CARD,
  fakeGateway,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  PURCHASED,
  recentPix,
  setupInitiateTests,
} from '../helpers/mercadopagoInitiate'
import { sessionToken } from '../helpers/session'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * O dono põe "cancelado" num pedido pago (D-0100): é só o andamento. A cliente não lê que o dinheiro voltou
 * antes de o Mercado Pago dizer, e o carrinho não volta a ser cobrado.
 */
let calls: Knobs['calls']
let getPaid: Knobs['getPaid']
setupInitiateTests({
  calls: [() => calls, (v) => (calls = v)],
  getPaid: [() => getPaid, (v) => (getPaid = v)],
})

const REFUNDED = { status: 'refunded', status_detail: 'refunded' }
let token: string
beforeAll(async () => {
  const email = `dono-cancela-${Date.now()}@exemplo.com.br`
  const password = 'senha-de-teste-longa'
  await payload.create({ collection: 'users', data: { email, password, roles: ['admin'] } })
  token = await sessionToken(payload, { email, password })
})
// Cada compra paga baixa o estoque do produto dos testes.
beforeEach(() =>
  payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  }),
)

/** O dono salva o andamento no painel. */
const setStatus = async (order: number, status: string) =>
  (
    await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/orders/${order}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${token}` },
        body: JSON.stringify({ status }),
      }),
    })
  ).status

/** Uma compra paga, como o aviso do Mercado Pago a fecha, com o pedido já cancelado pelo dono. */
async function cancelledPurchase(way: 'pix' | 'master') {
  const { cart, old, paymentId } = await recentPix(PIX_PENDING)
  await payload.db.updateOne({
    collection: 'transactions',
    where: { id: { equals: old.id } },
    data: { mercadopago: { paymentMethodId: way } },
  })
  const base = { ...((await getPaid(paymentId)) as PaymentResponse), payment_method_id: way }
  /** O aviso do Mercado Pago, com o pagamento nesta situação. */
  const notify = async (change: Partial<PaymentResponse>) => {
    getPaid = async () => ({ ...base, ...change })
    return settlePayment(await createLocalReq({}, payload), { ...base, ...change })
  }
  expect(await notify(APPROVED)).toBe('order-created')
  const read = () => payload.findByID({ collection: 'transactions', id: old.id, depth: 0 })
  const order = (await read()).order as number
  expect(await setStatus(order, 'cancelled')).toBe(200)
  return { cart, order, notify, read }
}

const orderOf = (id: number) => payload.findByID({ collection: 'orders', id, depth: 0 })
const labelOf = async (id: number) => orderSituation(await orderOf(id)).label
const confirmation = async (tx: Transaction) => {
  const status = await checkoutStatusReader({ gateway: fakeGateway, now: () => Date.now() })(
    payload,
    tx.mercadopago!.reference!,
    buyer.id,
  )
  // Sem tentativa, ou o "não sei" da leitura do Mercado Pago (que aqui nunca falha): o próprio valor.
  return typeof status === 'object' && status ? status.estado : status
}

/** "Pagar" outra vez o mesmo carrinho, no cartão e no Pix: "já comprado", e nada chega ao Mercado Pago. */
async function expectNoCharge(cart: Parameters<typeof initiateOn>[0]) {
  const charged = calls.length
  for (const way of [CARD, PIX]) {
    // Com a referência da compra da conta: a Confirmação dela diz "Cancelado".
    expect((await initiateOn(cart, way)).result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
  }
  expect(calls).toHaveLength(charged)
}

describe.each([
  ['Pix', 'pix'],
  ['cartão', 'master'],
] as const)('%s: o dono cancela um pedido pago', (_name, way) => {
  test('a cliente lê "Cancelado", nunca que o dinheiro voltou, e nada novo é cobrado', async () => {
    const { cart, order, read } = await cancelledPurchase(way)
    expect(await labelOf(order)).toBe('Cancelado')
    expect(await confirmation(await read())).not.toBe('devolvido')
    await expectNoCharge(cart)
  })

  test('o aviso do pagamento aprovado chega de novo → nenhum pedido novo, segue cancelado e sem cobrança', async () => {
    const { cart, order, notify, read } = await cancelledPurchase(way)
    const before = (await payload.count({ collection: 'orders' })).totalDocs
    expect(await notify(APPROVED)).toBe('already-settled')
    expect((await payload.count({ collection: 'orders' })).totalDocs).toBe(before)
    expect(await orderOf(order)).toMatchObject({ status: 'cancelled', paymentIssue: null })
    expect(await read()).toMatchObject({ status: 'succeeded', order })
    await expectNoCharge(cart)
  })

  test('só o reembolso lido no Mercado Pago mostra "Pagamento devolvido", e o carrinho segue comprado', async () => {
    const { cart, order, notify } = await cancelledPurchase(way)
    expect(await notify(REFUNDED)).toBe('issue-marked')
    expect(await orderOf(order)).toMatchObject({
      status: 'cancelled',
      paymentIssue: PAYMENT_ISSUES.refunded,
    })
    expect(await labelOf(order)).toBe('Pagamento devolvido')
    await expectNoCharge(cart)
  })
})
