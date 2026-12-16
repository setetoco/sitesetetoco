// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as signupRoute } from '@/app/(app)/conta/cadastro/route'
import { LIMITS, resetRateLimiters, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN } from '../helpers/fakeSiteverify'

/** O cadastro da cliente: a rota da loja (`POST /api/users` é só do admin). */
const signup = (body: unknown, ip: string) =>
  signupRoute(
    new Request('http://localhost:3000/conta/cadastro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      // Com o token do anti-robô que a tela manda.
      body: JSON.stringify({ ...(body as object), turnstileToken: HUMAN_TOKEN }),
    }),
  )

/**
 * Login, cadastro e "esqueci a senha" com limite por IP (e, no login, por IP + e-mail). A
 * conta não trava mais depois de senhas erradas: qualquer pessoa travaria a conta de outra
 * só errando a senha dela (achado F7 do Claude Security).
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-de-teste-123'
let email: string
let n = 0
const freshIp = () => `203.0.113.${++n}`

const post = (path: string, body: unknown, ip: string) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
      // Com o token do anti-robô que a tela do "esqueci a senha" manda (o login o ignora).
      body: JSON.stringify({ ...(body as object), turnstileToken: HUMAN_TOKEN }),
    }),
  })

const expectTooMany = async (response: Response) => {
  expect(response.status).toBe(429)
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
  const body = await response.json()
  // A API do Payload responde `errors[]`; as rotas da loja, `error`.
  expect(body.errors?.[0].message ?? body.error).toBe(TOO_MANY_REQUESTS)
}

beforeAll(async () => {
  // Os limites ligados (o setup dos testes os desliga).
  vi.stubEnv('RATE_LIMITS_OFF', '0')
  payload = await getPayload({ config })
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  await payload.create({
    collection: 'users',
    data: {
      email: `limite-admin-${Date.now()}@exemplo.com.br`,
      password: PASSWORD,
      roles: ['admin'],
    },
  })
  email = `limite-${Date.now()}@exemplo.com.br`
  await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles: ['customer'] },
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  resetRateLimiters()
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await deleteDocsCreatedSince(startedAt)
})

describe('login', () => {
  test('senha errada repetida no mesmo e-mail pelo mesmo IP → 429; outro e-mail ainda tenta', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.loginEmail.points; i++) {
      expect((await post('/login', { email, password: 'errada' }, ip)).status).toBe(401)
    }
    await expectTooMany(await post('/login', { email, password: PASSWORD }, ip))
    const other = await post('/login', { email: `x${email}`, password: 'errada' }, ip)
    expect(other.status).toBe(401)
  })

  test('o mesmo e-mail com maiúsculas e espaços conta junto', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.loginEmail.points; i++) {
      await post('/login', { email: i % 2 ? ` ${email.toUpperCase()} ` : email, password: 'x' }, ip)
    }
    await expectTooMany(await post('/login', { email, password: PASSWORD }, ip))
  })

  test('muitas tentativas do mesmo IP, e-mails diferentes → 429', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.login.points; i++) {
      await post('/login', { email: `${i}${email}`, password: 'x' }, ip)
    }
    await expectTooMany(await post('/login', { email, password: PASSWORD }, ip))
  })

  test('senhas erradas de vários IPs não travam a conta: a dona entra com a senha certa', async () => {
    for (let i = 0; i < 8; i++) {
      expect((await post('/login', { email, password: 'errada' }, freshIp())).status).toBe(401)
    }
    expect((await post('/login', { email, password: PASSWORD }, freshIp())).status).toBe(200)
  })
})

describe('cadastro e "esqueci a senha"', () => {
  test('cadastros demais do mesmo IP → 429', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const ip = freshIp()
    for (let i = 0; i < LIMITS.signup.points; i++) {
      const res = await signup(
        { name: 'Ana', email: `novo-${i}-${Date.now()}@exemplo.com.br`, password: PASSWORD },
        ip,
      )
      expect(res.status).toBe(200)
    }
    await expectTooMany(
      await signup(
        { name: 'Ana', email: `novo-x-${Date.now()}@exemplo.com.br`, password: PASSWORD },
        ip,
      ),
    )
  })

  test('senha recusada pela regra (D-0034) não gasta o limite de cadastros do IP', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const ip = freshIp()
    for (const password of ['12345678', 'senha123', 'curta', 'password1', 'qwerty123', '1234']) {
      const res = await signup(
        { name: 'Ana', email: `fraca-${Date.now()}@exemplo.com.br`, password },
        ip,
      )
      expect(res.status).toBe(400)
    }
    const res = await signup(
      { name: 'Ana', email: `boa-${Date.now()}@exemplo.com.br`, password: PASSWORD },
      ip,
    )
    expect(res.status).toBe(200)
  })

  test('POST /api/users anônimo: 403 e não gasta o limite de cadastros', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const ip = freshIp()
    for (let i = 0; i < LIMITS.signup.points + 1; i++) {
      const res = await post(
        '',
        { email: `api-${i}-${Date.now()}@exemplo.com.br`, password: PASSWORD },
        ip,
      )
      expect(res.status).toBe(403)
    }
    const res = await signup(
      { name: 'Ana', email: `depois-${Date.now()}@exemplo.com.br`, password: PASSWORD },
      ip,
    )
    expect(res.status).toBe(200)
  })

  test('"esqueci a senha" demais do mesmo IP → 429', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.forgotPassword.points; i++) {
      expect((await post('/forgot-password', { email }, ip)).status).toBe(200)
    }
    await expectTooMany(await post('/forgot-password', { email }, ip))
  })
})
