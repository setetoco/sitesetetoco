// @vitest-environment node
import { createHash } from 'node:crypto'

import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { APIError, createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import {
  consumeAccountLimit,
  consumeLimit,
  LIMITS,
  limitPayloadRequest,
  clearExpiredLimits,
  rateLimitsOff,
  resetRateLimiters,
  spendLimit,
  storedKey,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import { CARD_PAUSE_SECONDS } from '@/lib/checkout/cardMessages'
import {
  type CardReservation,
  cardPaused,
  countLateCardRefusal,
  finishCardAttempt,
  reserveCardAttempt,
} from '@/lib/rateLimit/cardRefusals'
import { limitRoute } from '@/lib/rateLimit/route'
import { LIMITS_CLEANUP_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import config from '@/payload.config'

import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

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

  test('a chave extra (o e-mail) entra como resumo: e-mail longo também fica no banco', async () => {
    const email = `${'a'.repeat(300)}@exemplo.com.br`
    await consumeLimit(payload, 'loginEmail', fromIp(freshIp()), email)
    const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
      key: string
    }>(sql`select key from rate_limits where key like 'loginEmail%'`)
    expect(rows).toHaveLength(1)
    expect(rows[0].key.length).toBeLessThanOrEqual(255)
    expect(rows[0].key).not.toContain('@')
  })

  test('pedido sem IP: conta numa chave só e avisa no log uma vez por limite', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await consumeLimit(payload, 'search', new Headers())
    await consumeLimit(payload, 'search', new Headers())
    await consumeLimit(payload, 'stock', new Headers())
    const calls = warn.mock.calls.filter(([message]) => String(message).includes('sem IP'))
    expect(calls).toHaveLength(2)
    expect(calls.map(([, fields]) => fields)).toEqual([{ limit: 'search' }, { limit: 'stock' }])
  })

  test('o contador fica no banco só com o nome do limite e um resumo protegido por segredo', async () => {
    const ip = freshIp()
    await consumeLimit(payload, 'signup', fromIp(ip))
    const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`select key, points from rate_limits`,
    )
    expect(rows).toEqual([{ key: storedKey(payload, 'signup', ip), points: 1 }])
  })

  // Decisão 5 da parte 6 (LGPD): nem o IP nem o e-mail legíveis na tabela, nem um resumo sem
  // segredo (que se refaz testando os IPs ou uma lista de e-mails).
  test('a tabela não tem IP, e-mail, conta nem resumo sem segredo', async () => {
    const ip = freshIp()
    const email = 'cliente.lgpd@exemplo.com.br'
    await consumeLimit(payload, 'loginEmail', fromIp(ip), email)
    await consumeAccountLimit(payload, 'paymentAccount', 4242)
    const reserved = await reserveCardAttempt(payload, fromIp(ip), 4242)
    if (reserved.ok) await finishCardAttempt(payload, reserved.reservation, true)
    const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
      key: string
    }>(sql`select key from rate_limits`)
    expect(rows.length).toBeGreaterThanOrEqual(5)
    const plainDigest = createHash('sha256').update(email).digest('base64url')
    for (const { key } of rows) {
      expect(key).toMatch(/^[a-zA-Z]+:[\w-]{43}$/)
      for (const secret of [ip, email, '4242', plainDigest, 'conta:', 'ip:', 'loja']) {
        expect(key).not.toContain(secret)
      }
    }
  })

  test('a limpeza apaga só as linhas vencidas', async () => {
    const db = (payload.db as unknown as PostgresAdapter).drizzle
    const now = Date.now()
    await db.execute(
      sql`insert into rate_limits (key, points, expire) values ('teste:vencida', 3, ${now - 1000}), ('teste:valendo', 2, ${now + 60_000}), ('teste:sem-prazo', 1, null)`,
    )
    expect(await clearExpiredLimits(payload)).toBe(1)
    const { rows } = await db.execute<{ key: string }>(
      sql`select key from rate_limits where key like 'teste:%' order by key`,
    )
    expect(rows.map(({ key }) => key)).toEqual(['teste:sem-prazo', 'teste:valendo'])
  })

  test('a limpeza roda pela fila do pagamento, a cada hora, sem depender de um timer do servidor', async () => {
    const task = payload.config.jobs.tasks?.find((t) => t.slug === LIMITS_CLEANUP_TASK)
    expect(task?.schedule).toEqual([
      expect.objectContaining({ cron: '17 * * * *', queue: PAYMENT_QUEUE }),
    ])
    expect(task?.retries).toBe(0)
    const db = (payload.db as unknown as PostgresAdapter).drizzle
    await db.execute(
      sql`insert into rate_limits (key, points, expire) values ('teste:vencida', 3, ${Date.now() - 1000})`,
    )
    const handler = task!.handler as (args: unknown) => Promise<{ output: { deleted: number } }>
    const req = await createLocalReq({}, payload)
    expect(await handler({ input: {}, req, job: {} })).toEqual({ output: { deleted: 1 } })
  })

  test('o resumo depende do segredo da loja: outro segredo, outra chave', () => {
    const other = { ...payload, secret: `${payload.secret}-outro` } as Payload
    expect(storedKey(payload, 'signup', '203.0.113.7')).not.toBe(
      storedKey(other, 'signup', '203.0.113.7'),
    )
    expect(storedKey(payload, 'signup', '203.0.113.7')).toBe(
      storedKey(payload, 'signup', '203.0.113.7'),
    )
  })

  test('o mesmo IP dá um resumo diferente em cada limite: as linhas de uma pessoa não se ligam', async () => {
    const ip = freshIp()
    await consumeLimit(payload, 'signup', fromIp(ip))
    await consumeLimit(payload, 'login', fromIp(ip))
    const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
      key: string
    }>(sql`select key from rate_limits`)
    const digests = rows.map(({ key }) => key.slice(key.indexOf(':') + 1))
    expect(digests).toHaveLength(2)
    expect(new Set(digests).size).toBe(2)
  })

  test('banco fora do ar: o contador em memória assume e ainda limita', async () => {
    // O limite abre conexões próprias com o construtor e as opções do pool da loja.
    class DownPool {
      options = {}
      query = () => Promise.reject(new Error('banco fora'))
      on() {}
      end = async () => undefined
    }
    const down = { db: { pool: new DownPool() }, secret: 'segredo-de-teste' }
    const headers = fromIp(freshIp())
    for (let i = 0; i < LIMITS.paymentPix.points; i++) {
      expect((await consumeLimit(down as unknown as Payload, 'paymentPix', headers)).ok).toBe(true)
    }
    expect((await consumeLimit(down as unknown as Payload, 'paymentPix', headers)).ok).toBe(false)
  })

  test('banco fora do ar: o alarme ao dono sai no log, uma vez, e não segura o pedido (P-2079)', async () => {
    class DownPool {
      options = {}
      query = () => Promise.reject(new Error('banco fora'))
      on() {}
      end = async () => undefined
    }
    const error = vi.fn()
    const down = {
      db: { pool: new DownPool() },
      secret: 'segredo-de-teste',
      logger: { error },
    } as unknown as Payload
    const headers = fromIp(freshIp())
    for (let i = 0; i < 3; i++) expect((await consumeLimit(down, 'contact', headers)).ok).toBe(true)
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith({
        msg: 'Limite de pedidos: o banco não respondeu, e os limites passaram para a memória de cada servidor',
      }),
    )
    // Só o log: sem dado do pedido (o IP), e 1 vez, por mais pedidos que venham.
    expect(JSON.stringify(error.mock.calls)).not.toContain(headers.get('x-forwarded-for'))
    expect(error.mock.calls.filter(([o]) => 'msg' in o && !('alarme' in o))).toHaveLength(1)
  })

  test('banco no ar: nenhum alarme da memória', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    await consumeLimit(payload, 'contact', fromIp(freshIp()))
    expect(error).not.toHaveBeenCalled()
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
    for (let i = 0; i < LIMITS.paymentPix.points + 3; i++) {
      expect((await consumeLimit(payload, 'paymentPix', headers)).ok).toBe(true)
    }
    vi.stubEnv('RATE_LIMITS_OFF', '0')
  })
})

describe('respostas do limite', () => {
  test('rota da loja: 429 com a frase, Retry-After e sem cache', async () => {
    const request = new Request('http://localhost/x', { headers: fromIp(freshIp()) })
    for (let i = 0; i < LIMITS.paymentPix.points; i++) {
      expect(await limitRoute('paymentPix', request)).toBeNull()
    }
    const response = (await limitRoute('paymentPix', request))!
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

/**
 * O teto de recusas do cartão (decisão 4 da parte 6): a conta pausa na 3ª recusa numa hora; o IP,
 * na 10ª; a pausa dura 1 h da recusa que atingiu o teto. Cada cartão reserva a recusa antes de ir
 * ao MP e só a recusa a mantém. A loja inteira, passada a 15ª, avisa o dono.
 */
describe('teto de recusas do cartão', () => {
  const ACCOUNT = LIMITS.cardRefusalsAccount.points
  const IP = LIMITS.cardRefusalsIp.points
  let account = 0
  /** Uma conta nova a cada chamada no arquivo: os contadores não se misturam. */
  const freshAccount = () => 900_000 + ++account

  /** Um pagamento com cartão inteiro: reserva e fecha (recusado ou não). Devolve se pausou. */
  async function attempt(headers: Headers, id: number, refused: boolean): Promise<boolean> {
    const reserved = await reserveCardAttempt(payload, headers, id)
    if (!reserved.ok) throw new Error(`reserva recusada (pausado: ${reserved.paused})`)
    return finishCardAttempt(payload, reserved.reservation, refused)
  }
  const keys = async () =>
    (
      await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
        key: string
        points: number
      }>(sql`select key, points from rate_limits where key like 'card%' order by key`)
    ).rows

  test('a conta: as 2 primeiras recusas não pausam; a 3ª pausa o cartão por 1 h', async () => {
    const headers = fromIp(freshIp())
    const id = freshAccount()
    for (let i = 1; i < ACCOUNT; i++) {
      expect(await attempt(headers, id, true)).toBe(false)
      expect(await cardPaused(payload, headers, id)).toEqual({ ok: true })
    }
    expect(await attempt(headers, id, true)).toBe(true)
    const paused = await cardPaused(payload, headers, id)
    expect(paused.ok).toBe(false)
    if (!paused.ok) {
      expect(paused.retryAfter).toBeGreaterThan(CARD_PAUSE_SECONDS - 60)
      expect(paused.retryAfter).toBeLessThanOrEqual(CARD_PAUSE_SECONDS)
    }
    // Pausado, a reserva seguinte diz que é pausa (não "em andamento").
    expect(await reserveCardAttempt(payload, headers, id)).toEqual({ ok: false, paused: true })
  })

  test('a mesma conta em outro IP continua pausada', async () => {
    const id = freshAccount()
    for (let i = 0; i < ACCOUNT; i++) await attempt(fromIp(freshIp()), id, true)
    expect((await cardPaused(payload, fromIp(freshIp()), id)).ok).toBe(false)
  })

  test('o IP: contas diferentes no mesmo IP (operadora do celular) só pausam na 10ª recusa', async () => {
    const ip = freshIp()
    for (let i = 1; i < IP; i++) {
      expect(await attempt(fromIp(ip), freshAccount(), true)).toBe(false)
    }
    expect(await cardPaused(payload, fromIp(ip), freshAccount())).toEqual({ ok: true })
    expect(await attempt(fromIp(ip), freshAccount(), true)).toBe(true)
    expect((await cardPaused(payload, fromIp(ip), freshAccount())).ok).toBe(false)
    expect(await cardPaused(payload, fromIp(freshIp()), freshAccount())).toEqual({ ok: true })
  })

  test('aprovado, cancelado ou sem resposta (não recusado): a reserva volta, nada conta', async () => {
    const headers = fromIp(freshIp())
    const id = freshAccount()
    for (let i = 0; i < ACCOUNT + 2; i++) expect(await attempt(headers, id, false)).toBe(false)
    expect(await cardPaused(payload, headers, id)).toEqual({ ok: true })
    expect((await keys()).every(({ points }) => points === 0)).toBe(true)
  })

  test('2 pagamentos ao mesmo tempo depois de 2 recusas: só 1 reserva passa; o outro é "em andamento", não pausa', async () => {
    const headers = fromIp(freshIp())
    const id = freshAccount()
    for (let i = 1; i < ACCOUNT; i++) await attempt(headers, id, true)
    const [a, b] = await Promise.all([
      reserveCardAttempt(payload, headers, id),
      reserveCardAttempt(payload, headers, id),
    ])
    const passed = [a, b].filter((r) => r.ok)
    expect(passed).toHaveLength(1)
    expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, paused: false })
    // O que passou é aprovado: volta a 2 recusas, e o próximo cartão passa.
    const ok = passed[0] as Extract<typeof a, { ok: true }>
    expect(await finishCardAttempt(payload, ok.reservation, false)).toBe(false)
    expect((await reserveCardAttempt(payload, headers, id)).ok).toBe(true)
  })

  // P-1196 (item 4.10 da auditoria): os pagamentos em curso contam no IP pela conta e pelo IP
  // juntos. Quem divide o IP da operadora no celular não recebe "pagamento em andamento" pelos
  // pagamentos das outras contas; as recusas do IP seguem somando todas as contas.
  test('10 cartões de outras contas em curso no mesmo IP, sem recusa: o de mais uma conta passa', async () => {
    const ip = freshIp()
    const open: CardReservation[] = []
    for (let i = 0; i < IP; i++) {
      const reserved = await reserveCardAttempt(payload, fromIp(ip), freshAccount())
      if (!reserved.ok) throw new Error('reserva recusada')
      open.push(reserved.reservation)
    }
    const other = await reserveCardAttempt(payload, fromIp(ip), freshAccount())
    expect(other.ok).toBe(true)
    if (other.ok) open.push(other.reservation)
    for (const reservation of open) await finishCardAttempt(payload, reservation, false)
  })

  test('a 9 recusas do IP (de outras contas), 2 cartões da mesma conta ao mesmo tempo: só 1 passa', async () => {
    const ip = freshIp()
    for (let i = 1; i < IP; i++) await attempt(fromIp(ip), freshAccount(), true)
    const id = freshAccount()
    const [a, b] = await Promise.all([
      reserveCardAttempt(payload, fromIp(ip), id),
      reserveCardAttempt(payload, fromIp(ip), id),
    ])
    expect([a, b].filter((r) => r.ok)).toHaveLength(1)
    expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, paused: false })
    for (const r of [a, b]) if (r.ok) await finishCardAttempt(payload, r.reservation, false)
  })

  test('só recusas pausam: com 1 recusa e 2 pagamentos em curso, a recusa de um deles (a 2ª) não pausa', async () => {
    const headers = fromIp(freshIp())
    const id = freshAccount()
    await attempt(headers, id, true)
    const a = await reserveCardAttempt(payload, headers, id)
    const b = await reserveCardAttempt(payload, headers, id)
    if (!a.ok || !b.ok) throw new Error('reserva recusada')
    expect(await finishCardAttempt(payload, a.reservation, true)).toBe(false)
    expect(await finishCardAttempt(payload, b.reservation, false)).toBe(false)
    expect(await cardPaused(payload, headers, id)).toEqual({ ok: true })
    // A 3ª recusa de verdade pausa.
    expect(await attempt(headers, id, true)).toBe(true)
  })

  test('pagamento em curso que nunca fecha (servidor caiu no meio) prende a conta só pela janela curta dele', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const headers = fromIp(freshIp())
      const id = freshAccount()
      for (let i = 1; i < ACCOUNT; i++) await attempt(headers, id, true)
      const lost = await reserveCardAttempt(payload, headers, id)
      expect(lost.ok).toBe(true)
      expect(await reserveCardAttempt(payload, headers, id)).toEqual({ ok: false, paused: false })
      // 11 min depois (o pagamento mais longo leva uns 2 min): a conta já não está presa.
      vi.setSystemTime(Date.now() + 11 * 60_000)
      expect((await reserveCardAttempt(payload, headers, id)).ok).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a devolução nunca deixa o contador negativo (a chave sumiu do banco no meio)', async () => {
    const headers = fromIp(freshIp())
    const id = freshAccount()
    const reserved = await reserveCardAttempt(payload, headers, id)
    if (!reserved.ok) throw new Error('reserva recusada')
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(
      sql`delete from rate_limits where key like 'cardInFlight:%'`,
    )
    await finishCardAttempt(payload, reserved.reservation, false)
    expect((await keys()).filter(({ points }) => points < 0)).toEqual([])
  })

  test('a recusa que chega depois (desafio do 3DS) conta só na conta, e a 3ª pausa', async () => {
    const ip = freshIp()
    const id = freshAccount()
    for (let i = 1; i < ACCOUNT; i++) await attempt(fromIp(ip), id, true)
    await countLateCardRefusal(payload, id)
    expect((await cardPaused(payload, fromIp(freshIp()), id)).ok).toBe(false)
    const rows = await keys()
    expect(
      rows.find(({ key }) => key === storedKey(payload, 'cardRefusalsIp', `ip:${ip}`))?.points,
    ).toBe(ACCOUNT - 1)
  })

  test('a reserva devolvida depois de a janela vencer não dá recusa a mais na janela seguinte (P-1184)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const headers = fromIp(freshIp())
      const id = freshAccount()
      const reserved = await reserveCardAttempt(payload, headers, id)
      if (!reserved.ok) throw new Error('reserva recusada')
      vi.setSystemTime(Date.now() + 61 * 60_000)
      await finishCardAttempt(payload, reserved.reservation, false)
      for (let i = 1; i < ACCOUNT; i++) expect(await attempt(headers, id, true)).toBe(false)
      expect(await attempt(headers, id, true)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('recusas mais velhas que 1 h não contam', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const headers = fromIp(freshIp())
      const id = freshAccount()
      for (let i = 1; i < ACCOUNT; i++) await attempt(headers, id, true)
      vi.setSystemTime(Date.now() + 61 * 60_000)
      expect(await attempt(headers, id, true)).toBe(false)
      expect(await cardPaused(payload, headers, id)).toEqual({ ok: true })
    } finally {
      vi.useRealTimers()
    }
  })

  test('a loja inteira: a 16ª recusa na hora (a do 3DS também conta) avisa o dono 1 vez, sem pausar ninguém', async () => {
    await clearPaymentJobs(payload)
    const limit = LIMITS.cardRefusalsStore.points
    for (let i = 0; i < limit; i++) await attempt(fromIp(freshIp()), freshAccount(), true)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    const lateId = freshAccount()
    await countLateCardRefusal(payload, lateId)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'recusas-loja' }])
    const extraIp = freshIp()
    const extraId = freshAccount()
    expect(await attempt(fromIp(extraIp), extraId, true)).toBe(false)
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'recusas-loja' }])
    expect(await cardPaused(payload, fromIp(extraIp), extraId)).toEqual({ ok: true })
    expect(await cardPaused(payload, new Headers(), lateId)).toEqual({ ok: true })
    await clearPaymentJobs(payload)
  })

  test('pedido sem IP: conta só pela conta (nunca uma chave única que pausaria todo mundo)', async () => {
    const id = freshAccount()
    for (let i = 0; i < ACCOUNT; i++) await attempt(new Headers(), id, true)
    expect((await cardPaused(payload, new Headers(), id)).ok).toBe(false)
    expect(await cardPaused(payload, new Headers(), freshAccount())).toEqual({ ok: true })
    expect((await keys()).map(({ key }) => key).sort()).toEqual(
      [
        storedKey(payload, 'cardInFlight', `conta:${id}`),
        storedKey(payload, 'cardPause', `conta:${id}`),
        storedKey(payload, 'cardRefusalsAccount', `conta:${id}`),
        storedKey(payload, 'cardRefusalsStore', 'loja'),
      ].sort(),
    )
  })

  test('o contador do pagamento fica no banco só com o resumo da conta e do IP', async () => {
    const ip = freshIp()
    const id = freshAccount()
    await attempt(fromIp(ip), id, true)
    const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key)
    expect((await keys()).sort(byKey)).toEqual(
      [
        { key: storedKey(payload, 'cardInFlight', `conta:${id}`), points: 0 },
        { key: storedKey(payload, 'cardInFlight', `ip:${ip}:conta:${id}`), points: 0 },
        { key: storedKey(payload, 'cardRefusalsAccount', `conta:${id}`), points: 1 },
        { key: storedKey(payload, 'cardRefusalsIp', `ip:${ip}`), points: 1 },
        { key: storedKey(payload, 'cardRefusalsStore', 'loja'), points: 1 },
      ].sort(byKey),
    )
  })

  test('limites desligados: nada conta e nada pausa', async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '1')
    try {
      const headers = fromIp(freshIp())
      const id = freshAccount()
      for (let i = 0; i < ACCOUNT + 1; i++) expect(await attempt(headers, id, true)).toBe(false)
      await countLateCardRefusal(payload, id)
      expect(await cardPaused(payload, headers, id)).toEqual({ ok: true })
    } finally {
      vi.stubEnv('RATE_LIMITS_OFF', '0')
    }
    expect(await keys()).toEqual([])
  })

  test('banco fora do ar: o contador em memória assume e ainda pausa', async () => {
    class DownPool {
      options = {}
      query = () => Promise.reject(new Error('banco fora'))
      on() {}
      end = async () => undefined
    }
    const down = { db: { pool: new DownPool() }, secret: 'segredo-de-teste' } as unknown as Payload
    const headers = fromIp(freshIp())
    const id = freshAccount()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (let i = 0; i < ACCOUNT; i++) {
      const reserved = await reserveCardAttempt(down, headers, id)
      if (!reserved.ok) throw new Error('reserva recusada')
      await finishCardAttempt(down, reserved.reservation, true)
    }
    expect((await cardPaused(down, headers, id)).ok).toBe(false)
  })

  test('falha ao contar ou ao ler: segue sem pausar, e o log não leva a chave', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // Banco e memória falham juntos: o contador lança em tudo.
    const fail = () => Promise.reject(new Error('falhou'))
    const { RateLimiterPostgres } = await import('rate-limiter-flexible')
    for (const method of ['get', 'penalty', 'reward', 'block'] as const) {
      vi.spyOn(RateLimiterPostgres.prototype, method).mockImplementation(fail)
    }
    const ip = freshIp()
    const id = freshAccount()
    for (let i = 0; i < ACCOUNT + 1; i++) expect(await attempt(fromIp(ip), id, true)).toBe(false)
    await countLateCardRefusal(payload, id)
    expect(await cardPaused(payload, fromIp(ip), id)).toEqual({ ok: true })
    expect(error).toHaveBeenCalled()
    const logged = JSON.stringify(error.mock.calls)
    expect(logged).not.toContain(ip)
    expect(logged).not.toContain(`conta:${id}`)
  })
})

/** O limite do pagamento pela conta (decisão 4 da parte 6), à parte do limite por IP. */
describe('limite do pagamento por conta', () => {
  test('10 a cada 10 min por conta, de qualquer IP; outra conta segue', async () => {
    const id = 800_000 + Math.floor(Math.random() * 1000)
    for (let i = 0; i < LIMITS.paymentAccount.points; i++) {
      expect(await consumeAccountLimit(payload, 'paymentAccount', id)).toEqual({ ok: true })
    }
    const blocked = await consumeAccountLimit(payload, 'paymentAccount', id)
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.retryAfter).toBeLessThanOrEqual(LIMITS.paymentAccount.duration)
    expect(await consumeAccountLimit(payload, 'paymentAccount', id + 1)).toEqual({ ok: true })
  })
})

/** P-1184: devolver o pedido gasto só no lugar e na janela em que ele entrou. */
describe('spendLimit: a devolução', () => {
  const POINTS = LIMITS.contact.points
  const spend = (headers: Headers, from = payload) => spendLimit(from, 'contact', headers)
  /** Quantos pedidos ainda cabem na janela. */
  const left = async (headers: Headers) => {
    let passed = 0
    while (passed <= POINTS && (await consumeLimit(payload, 'contact', headers)).ok) passed += 1
    return passed
  }

  /** A loja com o banco dos limites que cai e volta (`down`). O limite abre conexões próprias com ele. */
  function shakyPayload() {
    const store = (payload.db as unknown as PostgresAdapter).pool
    const state = { down: false, payload }
    class ShakyPool {
      options = {}
      query = (...args: unknown[]) =>
        state.down
          ? Promise.reject(new Error('banco ocupado'))
          : (store.query as (...all: unknown[]) => unknown).apply(store, args)
      on() {}
      end = async () => undefined
    }
    resetRateLimiters()
    state.payload = { db: { pool: new ShakyPool() }, secret: payload.secret } as unknown as Payload
    return state
  }

  test('devolve o pedido gasto na mesma janela, e só ele', async () => {
    const headers = fromIp(freshIp())
    for (let i = 1; i < POINTS; i++) await spend(headers)
    const { refund } = await spend(headers)
    await refund()
    expect(await left(headers)).toBe(1)
  })

  test('o pedido recusado também conta, e também volta', async () => {
    const headers = fromIp(freshIp())
    const spent = []
    for (let i = 0; i < POINTS * 2; i++) spent.push(await spend(headers))
    expect(spent.filter(({ result }) => !result.ok)).toHaveLength(POINTS)
    for (const { refund } of spent) await refund()
    expect(await left(headers)).toBe(POINTS)
  })

  test('a janela venceu: nada a devolver, e a seguinte não ganha pedido a mais', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const headers = fromIp(freshIp())
      const { refund } = await spend(headers)
      vi.setSystemTime(Date.now() + (LIMITS.contact.duration + 60) * 1000)
      await refund()
      expect(await left(headers)).toBe(POINTS)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a janela virou no mesmo instante, e a nova já tem gastos: ela não perde nenhum', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const headers = fromIp(freshIp())
      await spend(headers)
      // Gasto no último milissegundo da janela.
      vi.setSystemTime(Date.now() + LIMITS.contact.duration * 1000 - 1)
      const { refund } = await spend(headers)
      vi.setSystemTime(Date.now() + 2)
      for (let i = 0; i < POINTS; i++) await spend(headers)
      await refund()
      expect(await left(headers)).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  test('devoluções ao mesmo tempo nunca deixam saldo a mais', async () => {
    const headers = fromIp(freshIp())
    const { refund } = await spend(headers)
    await Promise.all(Array.from({ length: 6 }, () => refund()))
    expect(await left(headers)).toBe(POINTS)
  })

  test('contado na memória, com o banco fora: a devolução não tira o que está no banco', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const shaky = shakyPayload()
    const headers = fromIp(freshIp())
    for (let i = 1; i < POINTS; i++) await spend(headers, shaky.payload)
    shaky.down = true
    const { result, refund } = await spend(headers, shaky.payload)
    expect(result).toEqual({ ok: true })
    shaky.down = false
    await refund()
    expect(await left(headers)).toBe(1)
  })

  test('o banco falha na devolução: não derruba quem chamou, e o log sai sem a chave', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const ip = freshIp()
    const shaky = shakyPayload()
    const { refund } = await spend(fromIp(ip), shaky.payload)
    shaky.down = true
    await expect(refund()).resolves.toBeUndefined()
    expect(errors).toHaveBeenCalledWith(
      'Limite de pedidos: falha ao devolver',
      expect.objectContaining({ limit: 'contact' }),
    )
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(
      new RegExp(`${ip}|${storedKey(payload, 'contact', ip)}`),
    )
  })
})
