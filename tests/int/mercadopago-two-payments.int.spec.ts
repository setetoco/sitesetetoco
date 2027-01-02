// @vitest-environment node
import { createLocalReq } from 'payload'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { checkoutStatusReader } from '@/lib/checkout/status'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { confirmHeldRefund } from '@/payments/mercadopago/initiate/previousAttempts'
import { runPaymentCheck } from '@/payments/jobs/paymentCheck'
import { lastRead, settlePayment } from '@/payments/mercadopago/settle'
import type { Transaction } from '@/payload-types'

import {
  age,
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
  REFUSED_UNCONFIRMED,
  setupInitiateTests,
} from '../helpers/mercadopagoInitiate'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * 2 pagamentos na mesma compra (a mesma referência), um deles com valor diferente: o certo vira o pedido, e o
 * alerta do outro só sai quando ele volta inteiro. E a tentativa não paga com o "Pedido" preenchido, que só
 * existe em dado antigo (D-0100): não conta como paga e nunca libera cobrança.
 */

let calls: Knobs['calls']
let events: Knobs['events']
let getPaid: Knobs['getPaid']
let search: Knobs['search']
let cancelPaid: Knobs['cancelPaid']
setupInitiateTests({
  calls: [() => calls, (v) => (calls = v)],
  events: [() => events, (v) => (events = v)],
  getPaid: [() => getPaid, (v) => (getPaid = v)],
  search: [() => search, (v) => (search = v)],
  cancelPaid: [() => cancelPaid, (v) => (cancelPaid = v)],
})
beforeEach(async () => {
  await clearPaymentJobs(payload)
  await payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  })
})

const REFUNDED = { status: 'refunded', status_detail: 'refunded' }
const DISPUTED = { status: 'charged_back', status_detail: 'in_process' }
const REFUSED = { status: 'rejected', status_detail: 'cc_rejected_other_reason' }
const WRONG_AMOUNT = { transaction_amount: 99 }

const localReq = () => createLocalReq({}, payload)
const reload = (id: number) => payload.findByID({ collection: 'transactions', id, depth: 0 })
type Way = 'pix' | 'master'
type Shape = {
  way?: Way
  status?: Transaction['status']
  paymentIssue?: Transaction['paymentIssue']
  /** Sem o id do pagamento gravado: só a busca pela referência o acha. */
  withoutId?: boolean
  detail?: string
  minutesAgo?: number
}

/** Uma tentativa no estado dado, e o que o Mercado Pago responde dela (`answer` troca a resposta). */
async function attempt(mp: Partial<PaymentResponse> | Error, shape: Shape = {}) {
  const { way = 'pix', status = 'pending', paymentIssue, withoutId, detail, minutesAgo } = shape
  const { cart, old, paymentId } = await recentPix(PIX_PENDING)
  const base = {
    ...((await getPaid(paymentId)) as PaymentResponse),
    payment_method_id: way,
  } as PaymentResponse
  let now: PaymentResponse | Error = mp instanceof Error ? mp : { ...base, ...mp }
  getPaid = async () => {
    if (now instanceof Error) throw now
    return now
  }
  search = async () => {
    if (now instanceof Error) throw now
    return [now]
  }
  await payload.db.updateOne({
    collection: 'transactions',
    where: { id: { equals: old.id } },
    data: {
      status,
      ...(paymentIssue ? { paymentIssue } : {}),
      mercadopago: {
        paymentMethodId: way,
        ...(withoutId ? { paymentId: null } : {}),
        ...(detail ? { statusDetail: detail } : {}),
      },
    },
  })
  if (minutesAgo) await age(old.id, minutesAgo)
  await clearPaymentJobs(payload)
  events = []
  const read = () => now as PaymentResponse
  return {
    cart,
    old,
    paymentId,
    read,
    answer: (change: Partial<PaymentResponse> | Error) =>
      (now = change instanceof Error ? change : { ...base, ...change }),
    /** O aviso do Mercado Pago, como o webhook o aplica. */
    notify: async () => {
      const result = await settlePayment(await localReq(), read())
      await confirmHeldRefund(await localReq(), fakeGateway(), read())
      return result
    },
  }
}

/** "Pagar" de novo, por cartão e por Pix: a resposta é a dada, e nada chega a ser cobrado. */
async function expectNoCharge(cart: Parameters<typeof initiateOn>[0], result: unknown) {
  const charged = calls.length
  for (const way of [CARD, PIX]) {
    expect((await initiateOn(cart, way)).result).toEqual(result)
  }
  expect(calls).toHaveLength(charged)
}
// Com a referência da compra da conta: a tela abre a Confirmação dela.
const ALREADY_BOUGHT = {
  error: true,
  status: 409,
  message: PURCHASED,
  details: { reference: expect.any(String) },
}

/** O que a tela da compra mostra à cliente. */
const screen = async (tx: Transaction) =>
  checkoutStatusReader({ gateway: fakeGateway, now: () => Date.now() })(
    payload,
    tx.mercadopago!.reference!,
    buyer.id,
  )

describe('um pagamento contestado e outro aprovado na mesma compra', () => {
  /** Sem o id gravado: o 1º, de outro valor, contestado; o 2º, certo, aprovado. */
  async function both() {
    const a = await attempt(APPROVED, { withoutId: true, minutesAgo: 5 })
    const wrong = { ...a.read(), ...WRONG_AMOUNT, id: `${a.paymentId}1` } as PaymentResponse
    const right = { ...a.read(), ...REFUSED } as PaymentResponse
    const list = [wrong, right]
    search = async () => list
    getPaid = async (id) => list.find((p) => String(p.id) === id)!
    const notify = async (p: PaymentResponse) => {
      await settlePayment(await localReq(), p)
      await confirmHeldRefund(await localReq(), fakeGateway(), p)
    }
    await notify(wrong)
    Object.assign(wrong, DISPUTED)
    Object.assign(right, APPROVED)
    await notify(right)
    return { ...a, wrong, right, notify }
  }

  test('vira pedido; a marca do contestado fica até ele voltar inteiro', async () => {
    const { cart, old, wrong, right, notify } = await both()
    const marked = {
      status: 'succeeded',
      paymentIssue: 'valor diferente',
      mercadopago: { paymentId: String(right.id) },
    }
    expect(await reload(old.id)).toMatchObject(marked)
    for (const status_detail of ['in_process', 'settled', 'reimbursed', 'nova']) {
      Object.assign(wrong, { status_detail })
      await notify(wrong)
      await runPaymentCheck(await localReq(), fakeGateway(), {
        scope: { id: { equals: old.id } },
        now: Date.now() + 20 * 60_000,
      })
      expect(await reload(old.id)).toMatchObject(marked)
    }
    await expectNoCharge(cart, ALREADY_BOUGHT)
    Object.assign(wrong, REFUNDED)
    await notify(wrong)
    const after = await reload(old.id)
    expect(after).toMatchObject({ status: 'succeeded' })
    expect(after.paymentIssue ?? null).toBeNull()
  })

  test('a contestação do outro pagamento, com a compra paga: o dono é avisado uma vez, com o valor dele (C5)', async () => {
    const { old, wrong, notify } = await both()
    const before = await queuedOwnerAlerts(payload)
    for (const status_detail of ['in_process', 'settled']) {
      Object.assign(wrong, { status_detail })
      await notify(wrong)
    }
    const added = (await queuedOwnerAlerts(payload)).slice(before.length)
    expect(added).toEqual([
      {
        kind: 'contestacao-outro-pagamento',
        transaction: old.id,
        payment: String(wrong.id),
        paid: 9900,
      },
    ])
  })

  test('a marca que sai não conta como uma leitura do pagamento do pedido', async () => {
    const { old, wrong, notify } = await both()
    Object.assign(wrong, REFUNDED)
    await notify(wrong)
    expect((await reload(old.id)).paymentIssue ?? null).toBeNull()
    expect(await lastRead(await localReq(), old.id)).toBe('approved')
  })
})

test('aprovada sem pedido, reembolsada e aprovada de novo → barra outra vez, também a tela', async () => {
  const a = await attempt(APPROVED, { status: 'expired' })
  await a.notify()
  a.answer(REFUNDED)
  await a.notify()
  expect(await screen(a.old)).toEqual({ estado: 'devolvido' })
  a.answer(APPROVED)
  await a.notify()
  expect((await reload(a.old.id)).mercadopago?.statusDetail).toBe('accredited')
  expect(await screen(a.old)).toEqual({ estado: 'conferindo' })
  await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
})

describe('a tentativa não paga com o "Pedido" preenchido (dado antigo)', () => {
  const shapes = (['pending', 'failed', 'expired', 'cancelled'] as const).flatMap((status) =>
    (['pix', 'master'] as const).map((way) => [status, way] as const),
  )

  test.each(shapes)(
    '%s (%s): aprovada → dinheiro sem pedido, com um aviso; nada é ligado nem cobrado',
    async (status, way) => {
      const a = await attempt(APPROVED, { status, way })
      const order = await payload.create({
        collection: 'orders',
        data: { customer: buyer.id, amount: a.old.amount, currency: 'BRL' },
      })
      await payload.db.updateOne({
        collection: 'transactions',
        where: { id: { equals: a.old.id } },
        data: { order: order.id },
      })
      const orders = async () => (await payload.count({ collection: 'orders' })).totalDocs
      const before = await orders()
      expect(await a.notify()).toBe('ignored')
      expect(await a.notify()).toBe('ignored')
      expect(await reload(a.old.id)).toMatchObject({ status, paymentIssue: 'aprovado sem pedido' })
      expect(await orders()).toBe(before)
      expect(await queuedOwnerAlerts(payload)).toEqual([
        { kind: 'aprovado-sem-pedido', transaction: a.old.id, payment: a.paymentId },
      ])
      await expectNoCharge(a.cart, REFUSED_UNCONFIRMED)
      // Reembolsada, a marca é da tentativa, nunca daquele pedido.
      a.answer(REFUNDED)
      await a.notify()
      const untouched = await payload.findByID({ collection: 'orders', id: order.id, depth: 0 })
      expect(untouched.paymentIssue ?? null).toBeNull()
      expect(await screen(a.old)).toEqual({ estado: 'devolvido' })
    },
  )
})
