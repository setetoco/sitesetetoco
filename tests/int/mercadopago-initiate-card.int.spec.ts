import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, type PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CARD_PAUSED } from '@/lib/checkout/cardMessages'
import { resetRateLimiters } from '@/lib/rateLimit'
import { ATTEMPT_CUTOFF_MS } from '@/lib/checkout/deadline'
import type { PaymentResponse } from '@/payments/mercadopago/client'
import { markArrival } from '@/payments/mercadopago/initiateGuard'
import { settlePayment } from '@/payments/mercadopago/settle'
import type { Transaction } from '@/payload-types'

import {
  APPROVED,
  buyer,
  CARD,
  CHALLENGE_URL,
  CPF,
  gatewayBuilt,
  initiate,
  initiateOn,
  type Knobs,
  payload,
  PIX,
  PIX_PENDING,
  productID,
  PURCHASED,
  REFUSED_UNCONFIRMED,
  refusedConfirming,
  RUN,
  setupInitiateTests,
  siteverified,
  staleAttempt,
} from '../helpers/mercadopagoInitiate'

/** O "adiantar a fila" depois da resposta (o `after` do Next), espiado. */
const kick = vi.hoisted(() => vi.fn())
vi.mock('@/payments/jobs/kick', () => ({ kickPaymentQueue: kick }))

// O MP falso e as dependências do checkout que os testes daqui leem e trocam: cada
// variável fica ligada ao falso (`setupInitiateTests`, o preparo comum dos arquivos).
let calls: Knobs['calls']
let fail: Knobs['fail']
let duringCreate: Knobs['duringCreate']
let gotten: Knobs['gotten']
let getPaid: Knobs['getPaid']
let cancelPaid: Knobs['cancelPaid']
let events: Knobs['events']
let beforeInitiate: Knobs['beforeInitiate']
setupInitiateTests({
  calls: [() => calls, (value) => (calls = value)],
  fail: [() => fail, (value) => (fail = value)],
  duringCreate: [() => duringCreate, (value) => (duringCreate = value)],
  gotten: [() => gotten, (value) => (gotten = value)],
  getPaid: [() => getPaid, (value) => (getPaid = value)],
  cancelPaid: [() => cancelPaid, (value) => (cancelPaid = value)],
  events: [() => events, (value) => (events = value)],
  beforeInitiate: [() => beforeInitiate, (value) => (beforeInitiate = value)],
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

  test('402 que o gateway não leu é recusa: a frase geral de recusa, no log como aviso; a 3ª já responde a pausa, e a 4ª não chega ao MP', async () => {
    const ip = freshIp()
    fail = Object.assign(new Error('recusado'), { status: 402 })
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    for (let i = 0; i < 2; i++) {
      const { result, txs } = await payFrom(ip, CARD)
      // A recusa sem o motivo: o texto geral de recusa (`refusalMessage('geral')`), nunca o
      // "tente de novo" da falha, que levaria a cliente a mandar o mesmo cartão recusado.
      expect(result).toEqual({
        message: 'Pagamento iniciado.',
        reference: txs[0]!.mercadopago!.reference,
        status: 'rejected',
        recusa: 'geral',
      })
      expect(txs[0]?.status).toBe('failed')
    }
    const msgs = (spy: typeof error) =>
      spy.mock.calls.map(([entry]) => (entry as { msg?: string }).msg)
    expect(msgs(error)).not.toContain('Falha ao criar pagamento no Mercado Pago')
    expect(
      msgs(warn).filter((m) => m === 'Cartão recusado pelo Mercado Pago sem o motivo'),
    ).toHaveLength(2)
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
    expect(result).toMatchObject(REFUSED_UNCONFIRMED)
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
      msg: 'Cartão pendente anterior não cancelado no Mercado Pago',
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
