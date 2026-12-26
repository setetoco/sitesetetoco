// @vitest-environment node
import { createLocalReq } from 'payload'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'
import type { User } from '@/payload-types'

import {
  APPROVED,
  CARD,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  productID,
  setupInitiateTests,
  staleAttempt,
} from '../helpers/mercadopagoInitiate'

vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: vi.fn() }))

/**
 * O Pix já pago, e outra conta que entra em outra aba do mesmo navegador: a tela do Pagamento pode
 * dizer "venceu" e oferecer outro código (P-2073). Quem decide se cobra é o servidor: em nenhum
 * caminho dali sai uma 2ª cobrança pelo mesmo carrinho.
 */
let calls: Knobs['calls']
let getPaid: Knobs['getPaid']
let cancelPaid: Knobs['cancelPaid']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  getPaid: [() => getPaid, (value) => (getPaid = value)],
  cancelPaid: [() => cancelPaid, (value) => (cancelPaid = value)],
})

let other: User
beforeAll(async () => {
  other = await payload.create({
    collection: 'users',
    data: {
      email: `outra-conta-${Date.now()}@exemplo.com.br`,
      password: 'senha-de-teste-longa',
      roles: ['customer'],
    },
  })
})

// O pago vira pedido e baixa o estoque: ele volta, para o caso seguinte.
beforeEach(async () => {
  await payload.db.updateOne({
    collection: 'products',
    where: { id: { equals: productID } },
    data: { inventory: 50 },
  })
})

/** Pago no fim da validade de 1 h: a tela já diz "venceu". */
const paidPix = async () => {
  const setup = await staleAttempt(PIX, 'pix', APPROVED, 61)
  const settle = async () =>
    settlePayment(
      await createLocalReq({}, payload),
      (await getPaid(setup.paymentId)) as PaymentResponse,
    )
  return { ...setup, settle }
}
/** O que a loja sabe do Pix pago quando alguém tenta pagar de novo. */
const MOMENTS: [string, () => ReturnType<typeof paidPix>][] = [
  ['o aviso do Mercado Pago ainda não chegou', paidPix],
  [
    'o aviso já virou o pedido',
    async () => {
      const setup = await paidPix()
      expect(await setup.settle()).toBe('order-created')
      return setup
    },
  ],
  [
    'o Mercado Pago está fora do ar',
    async () => {
      const setup = await paidPix()
      getPaid = cancelPaid = async () => {
        throw new Error('fetch failed')
      }
      return setup
    },
  ],
  [
    'a loja já o tinha fechado como vencido, e o aviso chegou depois',
    async () => {
      const setup = await paidPix()
      await payload.update({
        collection: 'transactions',
        id: setup.old.id,
        data: { status: 'expired' },
      })
      expect(await setup.settle()).toBe('ignored')
      return setup
    },
  ],
  [
    'a loja já o tinha fechado como vencido, e o aviso ainda não chegou',
    async () => {
      const setup = await paidPix()
      await payload.update({
        collection: 'transactions',
        id: setup.old.id,
        data: { status: 'expired' },
      })
      return setup
    },
  ],
]
const WHO: [string, () => User | null | undefined][] = [
  ['a outra conta', () => other],
  ['ninguém na conta', () => null],
  ['a dona, que voltou', () => undefined],
]

describe.each(MOMENTS)('Pix pago; %s', (_moment, prepare) => {
  describe.each(WHO)('%s tenta de novo', (_who, user) => {
    test.each([
      ['Pix', PIX],
      ['cartão', CARD],
    ])('com %s → nada é cobrado', async (_way, payment) => {
      const { cart, old } = await prepare()
      const { result, txs } = await initiateOn(cart, payment, {}, {}, user())
      expect(result).toMatchObject({ error: true })
      expect(result).not.toHaveProperty('pix')
      // Só a tentativa do Pix pago, e nenhuma cobrança nova no Mercado Pago.
      expect(txs.map((tx) => tx.id)).toEqual([old.id])
      expect(calls).toHaveLength(1)
    })
  })
})
