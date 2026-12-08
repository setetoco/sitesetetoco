// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { APIError, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import {
  consumeLimit,
  LIMITS,
  limitPayloadRequest,
  rateLimitsOff,
  resetRateLimiters,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import { limitRoute } from '@/lib/rateLimit/route'
import config from '@/payload.config'

/**
 * O limite de pedidos por IP, com os contadores no Postgres da loja (`rate_limits`): vale para
 * todos os servidores. Banco fora do ar: o contador em memória assume.
 */
let payload: Payload
let n = 0
/** Um IP de documentação novo a cada chamada no arquivo: os contadores não se misturam. */
const freshIp = () => `198.51.100.${++n}`
const fromIp = (ip: string) => new Headers({ 'x-forwarded-for': ip })

beforeAll(async () => {
  // Os limites ligados (o setup dos testes os desliga).
  vi.stubEnv('RATE_LIMITS_OFF', '0')
  payload = await getPayload({ config })
  resetRateLimiters()
})
afterAll(() => {
  vi.unstubAllEnvs()
})
afterEach(async () => {
  vi.restoreAllMocks()
  resetRateLimiters()
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
})

describe('consumeLimit', () => {
  test('até o limite passa; o seguinte recebe o tempo de espera da janela', async () => {
    const headers = fromIp(freshIp())
    for (let i = 0; i < LIMITS.contact.points; i++) {
      expect(await consumeLimit(payload, 'contact', headers)).toEqual({ ok: true })
    }
    const blocked = await consumeLimit(payload, 'contact', headers)
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.retryAfter).toBeGreaterThan(0)
      expect(blocked.retryAfter).toBeLessThanOrEqual(LIMITS.contact.duration)
    }
  })

  test('outro IP, outro limite e outra chave extra contam à parte', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.loginEmail.points; i++) {
      await consumeLimit(payload, 'loginEmail', fromIp(ip), 'a@exemplo.com.br')
    }
    expect((await consumeLimit(payload, 'loginEmail', fromIp(ip), 'a@exemplo.com.br')).ok).toBe(
      false,
    )
    expect((await consumeLimit(payload, 'loginEmail', fromIp(ip), 'b@exemplo.com.br')).ok).toBe(
      true,
    )
    expect((await consumeLimit(payload, 'login', fromIp(ip))).ok).toBe(true)
    expect(
      (await consumeLimit(payload, 'loginEmail', fromIp(freshIp()), 'a@exemplo.com.br')).ok,
    ).toBe(true)
  })

  test('o contador fica no banco, sem o e-mail nem nada além do IP e do nome do limite', async () => {
    const ip = freshIp()
    await consumeLimit(payload, 'signup', fromIp(ip))
    const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`select key, points from rate_limits`,
    )
    expect(rows).toEqual([{ key: `signup:${ip}`, points: 1 }])
  })

  test('banco fora do ar: o contador em memória assume e ainda limita', async () => {
    const down = { db: { pool: { query: () => Promise.reject(new Error('banco fora')) } } }
    const headers = fromIp(freshIp())
    for (let i = 0; i < LIMITS.payment.points; i++) {
      expect((await consumeLimit(down as unknown as Payload, 'payment', headers)).ok).toBe(true)
    }
    expect((await consumeLimit(down as unknown as Payload, 'payment', headers)).ok).toBe(false)
  })
})

describe('rateLimitsOff', () => {
  test('desliga só fora de produção, e só com 1', () => {
    expect(rateLimitsOff({ RATE_LIMITS_OFF: '1', NODE_ENV: 'test' })).toBe(true)
    expect(rateLimitsOff({ RATE_LIMITS_OFF: '1', NODE_ENV: 'production' })).toBe(false)
    expect(rateLimitsOff({ RATE_LIMITS_OFF: 'true', NODE_ENV: 'test' })).toBe(false)
    expect(rateLimitsOff({ NODE_ENV: 'test' })).toBe(false)
  })

  test('desligado, nada conta', async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '1')
    const headers = fromIp(freshIp())
    for (let i = 0; i < LIMITS.payment.points + 3; i++) {
      expect((await consumeLimit(payload, 'payment', headers)).ok).toBe(true)
    }
    vi.stubEnv('RATE_LIMITS_OFF', '0')
  })
})

describe('respostas do limite', () => {
  test('rota da loja: 429 com a frase, Retry-After e sem cache', async () => {
    const request = new Request('http://localhost/x', { headers: fromIp(freshIp()) })
    for (let i = 0; i < LIMITS.payment.points; i++) {
      expect(await limitRoute('payment', request)).toBeNull()
    }
    const response = (await limitRoute('payment', request))!
    expect(response.status).toBe(429)
    expect(await response.json()).toEqual({ error: TOO_MANY_REQUESTS })
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  test('dentro do Payload: erro 429 público e Retry-After na resposta; a Local API não conta', async () => {
    const req = { payload, payloadAPI: 'REST', headers: fromIp(freshIp()) } as PayloadRequest
    for (let i = 0; i < LIMITS.signup.points; i++) await limitPayloadRequest(req, 'signup')
    const error = await limitPayloadRequest(req, 'signup').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(APIError)
    expect(error).toMatchObject({ status: 429, message: TOO_MANY_REQUESTS, isPublic: true })
    expect(Number(req.responseHeaders?.get('retry-after'))).toBeGreaterThan(0)

    const local = { ...req, payloadAPI: 'local', responseHeaders: undefined } as PayloadRequest
    for (let i = 0; i < LIMITS.signup.points + 2; i++) await limitPayloadRequest(local, 'signup')
  })
})
