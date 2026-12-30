import { createLocalReq } from 'payload'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { settlePayment } from '@/payments/mercadopago/settle'

import { checkoutData } from '../helpers/checkoutData'
import {
  APPROVED,
  attemptsQuery,
  buyer,
  CARD,
  databaseError,
  GENERATING,
  initiate,
  initiateOn,
  type Knobs,
  meService,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  PURCHASED,
  recentPix,
  REFUSED_UNCONFIRMED,
  refusedConfirming,
  refusedGenerating,
  refusedInProgress,
  setupInitiateTests,
} from '../helpers/mercadopagoInitiate'
import { clearPaymentJobs, queuedOtherPix } from '../helpers/paymentQueue'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let getPaid: Knobs['getPaid']
let cancelPaid: Knobs['cancelPaid']
let events: Knobs['events']
let melhorEnvio: Knobs['melhorEnvio']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  getPaid: [() => getPaid, (value) => (getPaid = value)],
  cancelPaid: [() => cancelPaid, (value) => (cancelPaid = value)],
  events: [() => events, (value) => (events = value)],
  melhorEnvio: [() => melhorEnvio, (value) => (melhorEnvio = value)],
})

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

const SWITCH_FAILED =
  'Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes.'
const NEW_CODE_FAILED = 'Não foi possível gerar um novo código agora. Tente de novo em instantes.'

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

  // Na dúvida, não cobra: a situação que a loja não conhece conta como ainda cobrando.
  test.each([
    ['numa situação que a loja não conhece', { status: 'novo_status' }],
    ['sem a situação', { status: undefined }],
  ])('antigo lido %s → 409 "sendo confirmado", nada cancelado nem cobrado', async (_name, mp) => {
    const { cart, old, paymentId } = await recentPix(mp)
    events = []
    const { result, txs } = await initiateOn(cart, CARD)
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(events).toEqual([`get:${paymentId}`])
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
  })

  test('o cancelamento responde numa situação que a loja não conhece, com o Pix já vencido → 409 "sendo confirmado", nada cobrado', async () => {
    const { cart, old, paymentId } = await recentPix(pixExpiredFor(10 * 60_000))
    cancelPaid = async (id) => ({ ...(await getPaid(id)), status: 'novo_status' })
    const error = vi.spyOn(payload.logger, 'error')
    events = []
    const { result } = await initiateOn(cart, CARD)
    expect(error).toHaveBeenCalledWith({
      msg: 'ALERTA: Pix em análise no Mercado Pago depois do cancelamento: pode ser aprovado',
      transactionID: old.id,
    })
    expect(result).toEqual(refusedConfirming(old.mercadopago!.reference!))
    expect(events).toEqual([`get:${paymentId}`, `cancel:${paymentId}`])
    expect(calls).toHaveLength(1)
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
      expect(result).toEqual(REFUSED_UNCONFIRMED)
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
      expect(result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference: expect.any(String) },
      })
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
      expect(result).toEqual(REFUSED_UNCONFIRMED)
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

  test('MP respondeu ao cancelamento sem cancelar (continua pendente) → 503 pix_cancelamento, nada criado, o alerta no log e o cancelamento na fila', async () => {
    const { cart, old } = await recentPix(PIX_PENDING)
    await clearPaymentJobs(payload)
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
    // De Pix para Pix, a frase diz o que ela fez (texto do dono); no cartão, a de trocar a forma.
    expect(result).toEqual({
      error: true,
      status: 503,
      code: 'pix_cancelamento',
      message: NEW_CODE_FAILED,
    })
    expect(calls).toHaveLength(1)
    expect(txs.map((t) => [t.id, t.status])).toEqual([[old.id, 'pending']])
    // A fila tenta de novo cancelar só ele, mesmo que a cliente desista.
    expect(await queuedOtherPix(payload)).toEqual([
      { cart: cart.id, paid: old.id, only: old.id, mark: expect.any(Number) },
    ])
    await clearPaymentJobs(payload)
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
    expect(result).toEqual(REFUSED_UNCONFIRMED)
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
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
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
    expect(result).toEqual({
      error: true,
      status: 409,
      message: PURCHASED,
      details: { reference: expect.any(String) },
    })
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
    expect(result).toEqual(REFUSED_UNCONFIRMED)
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
      expect(result).toEqual({
        error: true,
        status: 409,
        message: PURCHASED,
        details: { reference: expect.any(String) },
      })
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
