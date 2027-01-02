// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import {
  type ChargebackCase,
  mercadoPagoDisputes,
  outcomeMismatch,
  outcomeOf,
  resetDisputesCaller,
} from '@/payments/mercadopago/disputes'

/**
 * As leituras do Mercado Pago dos avisos opcionais (`disputes.ts`), com o `fetch` falso: o que
 * cada resposta vira, e que "não sei" nunca vira "não tem". Nada sai para a internet.
 */
const TOKEN = ['token', 'de', 'teste', 'das', 'leituras'].join('-')
const saved = process.env.MERCADOPAGO_ACCESS_TOKEN

type Call = { url: string; headers: Record<string, string>; signal: unknown }
let calls: Call[]
let answers: Map<string, () => Response | Promise<Response>>

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  calls.push({
    url,
    headers: (init?.headers ?? {}) as Record<string, string>,
    signal: init?.signal,
  })
  const answer = answers.get(url.replace('https://api.mercadopago.com', ''))
  if (!answer) return new Response('{}', { status: 404 })
  return answer()
}) as typeof fetch

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = TOKEN
  calls = []
  answers = new Map()
  resetDisputesCaller()
})
afterEach(() => {
  process.env.MERCADOPAGO_ACCESS_TOKEN = saved
})

describe('a referência do pagamento no formato antigo', () => {
  test('200: a referência, com o token e um prazo', async () => {
    answers.set('/v1/payments/123', json({ id: 123, external_reference: 'ref-da-tentativa' }))
    expect(await mercadoPagoDisputes(fakeFetch).paymentReference('123')).toEqual({
      ok: true,
      value: 'ref-da-tentativa',
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal)
  })

  test('sem referência: `null`, que não é falha', async () => {
    answers.set('/v1/payments/5', json({ id: 5 }))
    expect(await mercadoPagoDisputes(fakeFetch).paymentReference('5')).toEqual({
      ok: true,
      value: null,
    })
  })

  test('404: não existe', async () => {
    expect(await mercadoPagoDisputes(fakeFetch).paymentReference('6')).toEqual({
      ok: false,
      reason: 'not-found',
    })
  })

  test.each([
    ['500', json({ message: 'erro' }, 500)],
    ['429', json({ message: 'devagar' }, 429)],
    ['resposta torta', json({ external_reference: 42 })],
    ['corpo que não é JSON', () => new Response('<html>', { status: 200 })],
    [
      'rede fora',
      () => {
        throw new TypeError('fetch failed')
      },
    ],
  ])('%s: "não sei", nunca "não tem"', async (_, answer) => {
    answers.set('/v1/payments/7', answer)
    expect(await mercadoPagoDisputes(fakeFetch).paymentReference('7')).toEqual({
      ok: false,
      reason: 'unavailable',
    })
  })

  test('número fora do formato: nem pergunta', async () => {
    expect(await mercadoPagoDisputes(fakeFetch).paymentReference('1/../users/me')).toEqual({
      ok: false,
      reason: 'not-found',
    })
    expect(calls).toEqual([])
  })

  test('sem o token: falha na hora, sem chamar nada', () => {
    delete process.env.MERCADOPAGO_ACCESS_TOKEN
    expect(() => mercadoPagoDisputes(fakeFetch)).toThrow()
    expect(calls).toEqual([])
  })
})

describe('o caso de uma contestação', () => {
  const kase = {
    id: 987,
    date_documentation_deadline: '2027-01-09T23:59:59.000-04:00',
    date_created: '2027-01-02T10:00:00.000-04:00',
    documentation_status: 'pending',
    coverage_applied: null,
  }

  test('lê a conta uma vez e manda o id dela no `X-Caller-Id`', async () => {
    answers.set('/users/me', json({ id: 445566, email: 'dona@exemplo.com.br' }))
    answers.set('/v1/chargebacks/987', json(kase))
    const client = mercadoPagoDisputes(fakeFetch)
    expect(await client.chargeback('987')).toEqual({
      ok: true,
      value: {
        deadline: kase.date_documentation_deadline,
        openedAt: kase.date_created,
        documentationStatus: 'pending',
        coverageApplied: null,
      },
    })
    await mercadoPagoDisputes(fakeFetch).chargeback('987')
    expect(calls.map((c) => c.url.replace('https://api.mercadopago.com', ''))).toEqual([
      '/users/me',
      '/v1/chargebacks/987',
      '/v1/chargebacks/987',
    ])
    expect(calls[1]!.headers['X-Caller-Id']).toBe('445566')
  })

  test('a conta que não responde não fica guardada, e o caso é "não sei"', async () => {
    answers.set('/users/me', json({}, 500))
    expect(await mercadoPagoDisputes(fakeFetch).chargeback('987')).toEqual({
      ok: false,
      reason: 'unavailable',
    })
    answers.set('/users/me', json({ id: 1 }))
    answers.set('/v1/chargebacks/987', json(kase))
    expect((await mercadoPagoDisputes(fakeFetch).chargeback('987')).ok).toBe(true)
    expect(calls.at(-1)!.headers['X-Caller-Id']).toBe('1')
  })

  test('data torta fica vazia, sem derrubar a leitura', async () => {
    answers.set('/users/me', json({ id: 1 }))
    answers.set('/v1/chargebacks/987', json({ ...kase, date_documentation_deadline: 'amanhã' }))
    const read = await mercadoPagoDisputes(fakeFetch).chargeback('987')
    expect(read).toMatchObject({ ok: true, value: { deadline: null } })
  })

  test('404: não existe; 500: não sei', async () => {
    answers.set('/users/me', json({ id: 1 }))
    const client = mercadoPagoDisputes(fakeFetch)
    expect(await client.chargeback('111')).toEqual({ ok: false, reason: 'not-found' })
    answers.set('/v1/chargebacks/222', json({}, 500))
    expect(await client.chargeback('222')).toEqual({ ok: false, reason: 'unavailable' })
  })
})

describe('o resultado de um caso (P-2434)', () => {
  const kase = (documentationStatus: string | null, coverageApplied: boolean | null) => ({
    deadline: null,
    openedAt: null,
    documentationStatus,
    coverageApplied,
  })

  // O fim vem do status do caso na order; a decisão da API tem de dizer o mesmo.
  test.each<[string | undefined, string | null, boolean | null, ReturnType<typeof outcomeOf>]>([
    [undefined, 'valid', true, 'aberta'],
    ['in_process', 'valid', true, 'aberta'],
    ['in_process', 'invalid', false, 'aberta'],
    ['reimbursed', 'valid', true, 'ganha'],
    ['reimbursed', 'pending', true, 'ganha'],
    ['settled', 'invalid', false, 'perdida'],
    ['settled', 'not_supplied', false, 'perdida'],
    ['reimbursed', 'valid', false, 'aberta'],
    ['settled', 'valid', true, 'aberta'],
    ['reimbursed', 'valid', null, 'aberta'],
    ['algo-novo', 'valid', true, 'aberta'],
  ])('caso %s na order, documentação %s, cobertura %s: %s', (status, doc, coverage, outcome) => {
    expect(outcomeOf(kase(doc, coverage), status)).toBe(outcome)
  })

  // O que vai ao log como erro: o caso saiu de `in_process` sem dar resultado.
  test.each<[string | undefined, boolean | null, boolean]>([
    [undefined, true, false],
    ['in_process', true, false],
    ['in_process', null, false],
    ['reimbursed', true, false],
    ['settled', false, false],
    ['reimbursed', false, true],
    ['settled', true, true],
    ['reimbursed', null, true],
    ['algo-novo', true, true],
  ])('caso %s na order, cobertura %s: conferir %s', (status, coverage, check) => {
    expect(outcomeMismatch(kase('valid', coverage), status)).toBe(check)
  })

  test('situação que a loja não conhece nunca vira ganha', () => {
    const unknown: ChargebackCase = kase('x', true)
    expect(outcomeOf(unknown, 'x')).toBe('aberta')
    expect(outcomeOf(unknown)).toBe('aberta')
  })
})
