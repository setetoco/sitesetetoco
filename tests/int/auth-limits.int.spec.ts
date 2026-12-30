// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as signupRoute } from '@/app/(app)/conta/cadastro/route'
import {
  consumeLimit,
  LIMITS,
  resetRateLimiters,
  storedKey,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN } from '../helpers/fakeSiteverify'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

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

const post = (path: string, body: unknown, ip: string, headers: Record<string, string> = {}) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip, ...headers },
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
  // O admin nasce antes da cliente.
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
const db = () => (payload.db as unknown as PostgresAdapter).drizzle

afterEach(async () => {
  vi.restoreAllMocks()
  resetRateLimiters()
  await db().execute(sql`delete from rate_limits`)
  await clearPaymentJobs(payload)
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

// O limite por IP conta só senha errada: muitas clientes dividem o IP da operadora ou de um Wi-Fi. A certa
// devolve o que gastou, e só isso: quem tem uma conta própria não ganha tentativas nas dos outros.
describe('a senha certa e o limite por IP', { timeout: 30_000 }, () => {
  const POINTS = LIMITS.login.points
  /** O gasto do IP agora (`login`). */
  const spent = async (ip: string) => {
    const { rows } = await db().execute<{ points: number }>(
      sql`select points from rate_limits where key = ${storedKey(payload, 'login', ip)}`,
    )
    return rows[0]?.points ?? 0
  }
  let seq = 0
  /** A senha errada num e-mail nunca usado: só o limite por IP a conta. */
  const wrong = async (ip: string) =>
    (await post('/login', { email: `alvo-${++seq}-${email}`, password: 'errada' }, ip)).status
  const right = async (ip: string, own = email) =>
    (await post('/login', { email: own, password: PASSWORD }, ip)).status
  const account = async (data: { emailUnconfirmed?: boolean } = {}) => {
    const own = `propria-${++seq}-${email}`
    await payload.create({
      collection: 'users',
      data: { email: own, password: PASSWORD, roles: ['customer'], ...data },
    })
    return own
  }

  test('mais clientes que o limite entram certo pelo mesmo IP: todas entram, e nada fica gasto', async () => {
    const ip = freshIp()
    const accounts = await Promise.all(Array.from({ length: POINTS + 1 }, () => account()))
    for (const own of accounts) expect(await right(ip, own)).toBe(200)
    expect(await spent(ip)).toBe(0)
  })

  test('muitas entram certo no mesmo instante: as recusadas também não gastam, e quem tenta de novo entra', async () => {
    const ip = freshIp()
    const accounts = await Promise.all(Array.from({ length: POINTS * 2 }, () => account()))
    const statuses = await Promise.all(accounts.map((own) => right(ip, own)))
    // O teste só vale se alguma passou do limite.
    expect(statuses).toContain(429)
    expect(await spent(ip)).toBe(0)
    expect(await right(ip, accounts[0])).toBe(200)
  })

  test('a senha certa não apaga as erradas: a conta própria não dá tentativas nas dos outros', async () => {
    const ip = freshIp()
    for (let i = 0; i < POINTS - 1; i++) expect(await wrong(ip)).toBe(401)
    for (let i = 0; i < 3; i++) expect(await right(ip)).toBe(200)
    expect(await spent(ip)).toBe(POINTS - 1)
    expect(await wrong(ip)).toBe(401)
    expect(await wrong(ip)).toBe(429)
    // Nem a conta própria passa agora: a recusa vem antes da senha.
    expect(await right(ip)).toBe(429)
  })

  test('tudo ao mesmo tempo, com 3 contas próprias entrando no meio: nunca passa do limite de erradas', async () => {
    const ip = freshIp()
    const own = await Promise.all([account(), account(), account()])
    const tries = Array.from({ length: 30 }, (_, i) =>
      i % 3 === 0 ? right(ip, own[(i / 3) % 3]) : wrong(ip),
    )
    const statuses = await Promise.all(tries)
    expect(statuses).toContain(200)
    let tested = statuses.filter((status) => status === 401).length
    // E segue insistindo, uma conta própria a cada errada, até a loja parar.
    for (let i = 0; i < POINTS * 2; i++) {
      await right(ip, own[i % 3])
      if ((await wrong(ip)) === 401) tested += 1
    }
    expect(tested).toBe(POINTS)
    expect(await wrong(ip)).toBe(429)
  })

  test('erradas ao mesmo tempo: exatamente o limite chega à conferência da senha', async () => {
    const ip = freshIp()
    const statuses = await Promise.all(Array.from({ length: POINTS * 2 }, () => wrong(ip)))
    expect(statuses.filter((status) => status === 401)).toHaveLength(POINTS)
  })

  test('o limite por conta continua: depois de 5 entradas certas, a 6ª no mesmo IP é recusada', async () => {
    const ip = freshIp()
    for (let i = 0; i < LIMITS.loginEmail.points; i++) expect(await right(ip)).toBe(200)
    expect(await right(ip)).toBe(429)
  })

  test('a tentativa que o limite por conta recusou não testou senha: não gasta o do IP', async () => {
    const ip = freshIp()
    for (let i = 0; i < POINTS; i++) await post('/login', { email, password: 'errada' }, ip)
    expect(await spent(ip)).toBe(LIMITS.loginEmail.points)
    // Quem divide o IP com ela ainda entra.
    expect(await right(ip, await account())).toBe(200)
  })

  test('conta por confirmar, com a senha certa: conta como errada (não revela que existe)', async () => {
    const ip = freshIp()
    expect(await right(ip, await account({ emailUnconfirmed: true }))).toBe(401)
    expect(await spent(ip)).toBe(1)
  })

  test('a nova senha do "esqueci a senha", que também entra na conta, não devolve o que não gastou', async () => {
    const ip = freshIp()
    for (let i = 0; i < 3; i++) await post('/login', { email, password: 'errada' }, ip)
    const all = async () =>
      (await db().execute(sql`select key, points from rate_limits order by key`)).rows
    const before = await all()
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    expect((await post('/reset-password', { token, password: PASSWORD }, ip)).status).toBe(200)
    expect(await all()).toEqual(before)
  })
})

// Cada teste faz mais de 30 logins, e cada login roda o PBKDF2 da senha: no PC do dono, ~7 s por
// teste. O prazo cobre essa conta (medida), não uma espera.
describe(
  'senhas erradas numa conta, de vários IPs (decisão 8 da parte 6)',
  { timeout: 30_000 },
  () => {
    const WRONG = LIMITS.wrongPasswords.points

    test('passou do teto numa hora: 1 aviso ao dono, e a conta segue entrando com a senha certa', async () => {
      for (let i = 0; i < WRONG; i++) {
        // Maiúsculas e espaços contam no mesmo e-mail.
        const typed = i % 2 ? email : `  ${email.toUpperCase()} `
        expect((await post('/login', { email: typed, password: 'errada' }, freshIp())).status).toBe(
          401,
        )
      }
      expect(await queuedOwnerAlerts(payload)).toEqual([])
      for (let i = 0; i < 3; i++) {
        expect((await post('/login', { email, password: 'errada' }, freshIp())).status).toBe(401)
      }
      // Um aviso só, por mais que continuem.
      expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'senhas-erradas' }])
      expect((await post('/login', { email, password: PASSWORD }, freshIp())).status).toBe(200)
    })

    test('o login do servidor (Local API) não conta', async () => {
      for (let i = 0; i <= WRONG; i++) {
        await payload
          .login({ collection: 'users', data: { email, password: 'errada' } })
          .catch(() => {})
      }
      expect(await queuedOwnerAlerts(payload)).toEqual([])
      const { rows } = await db().execute(
        sql`select key from rate_limits where key like 'wrongPasswords:%'`,
      )
      expect(rows).toEqual([])
    })

    test('entrar com a senha certa não conta', async () => {
      for (let i = 0; i <= WRONG; i++) {
        expect((await post('/login', { email, password: PASSWORD }, freshIp())).status).toBe(200)
      }
      expect(await queuedOwnerAlerts(payload)).toEqual([])
    })

    test('o contador fica no banco só com o resumo protegido, nunca o e-mail', async () => {
      await post('/login', { email, password: 'errada' }, freshIp())
      const { rows } = await db().execute(
        sql`select key, points from rate_limits where key like 'wrongPasswords:%'`,
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ points: 1 })
      expect(String(rows[0]!.key)).toMatch(/^wrongPasswords:[\w-]{43}$/)
      expect(String(rows[0]!.key)).not.toContain(email.split('@')[0])
    })
  },
)

describe('login vindo de outro site (P-1720)', () => {
  const login = (headers: Record<string, string>) =>
    post('/login', { email, password: PASSWORD }, freshIp(), headers)

  test.each([
    ['outro site (Sec-Fetch-Site)', { 'Sec-Fetch-Site': 'cross-site' }],
    ['subdomínio (same-site)', { 'Sec-Fetch-Site': 'same-site' }],
    ['outra Origin, sem Sec-Fetch-Site', { Origin: 'https://outro.exemplo.com' }],
  ])('%s: 403, sem cookie de login', async (_name, headers) => {
    const response = await login(headers)
    expect(response.status).toBe(403)
    expect(response.headers.get('set-cookie') ?? '').not.toMatch(/payload-token=[^;]/)
  })

  test('formulário comum (multipart com `_payload`): de outro site 403; da loja entra (o vetor existe)', async () => {
    const send = (site: string) => {
      const form = new FormData()
      form.set('_payload', JSON.stringify({ email, password: PASSWORD }))
      return handleEndpoints({
        config,
        request: new Request('http://localhost:3000/api/users/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': freshIp(), 'Sec-Fetch-Site': site },
          body: form,
        }),
      })
    }
    const foreign = await send('cross-site')
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('set-cookie') ?? '').not.toMatch(/payload-token=[^;]/)
    const own = await send('same-origin')
    expect(own.status).toBe(200)
    expect(own.headers.get('set-cookie')).toMatch(/payload-token=[^;]/)
  })

  test.each([
    ['a própria loja (same-origin)', { 'Sec-Fetch-Site': 'same-origin' }],
    ['digitado ou favorito (none)', { 'Sec-Fetch-Site': 'none' }],
    ['a Origin da loja, sem Sec-Fetch-Site', { Origin: 'http://localhost:3000' }],
    ['fora de navegador (sem os dois)', {}],
  ])('%s: entra', async (_name, headers) => {
    const response = await login(headers)
    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toMatch(/payload-token=[^;]/)
  })

  test('a nova senha do "esqueci a senha" (que entra na conta) vinda de outro site: 403, sem cookie', async () => {
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    const reset = (headers: Record<string, string>) =>
      post('/reset-password', { token, password: PASSWORD }, freshIp(), headers)
    const foreign = await reset({ 'Sec-Fetch-Site': 'cross-site' })
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('set-cookie') ?? '').not.toMatch(/payload-token=[^;]/)
    // O mesmo token, da própria loja, segue valendo.
    const own = await reset({ 'Sec-Fetch-Site': 'same-origin' })
    expect(own.status).toBe(200)
    expect(own.headers.get('set-cookie')).toMatch(/payload-token=[^;]/)
  })

  test('recusado antes de contar: não gasta os limites do login', async () => {
    const ip = freshIp()
    for (let i = 0; i <= LIMITS.loginEmail.points; i++) {
      await post('/login', { email, password: 'errada' }, ip, { 'Sec-Fetch-Site': 'cross-site' })
    }
    expect((await post('/login', { email, password: PASSWORD }, ip)).status).toBe(200)
  })
})

describe('cadastro e "esqueci a senha"', () => {
  test('cadastros demais do mesmo IP → 429', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const ip = freshIp()
    // O limite gasto até o último (60 cadastros de verdade passariam do tempo do teste).
    for (let i = 0; i < LIMITS.signup.points - 1; i++) {
      await consumeLimit(payload, 'signup', new Headers({ 'x-forwarded-for': ip }))
    }
    const last = await signup(
      { name: 'Ana Souza', email: `novo-${Date.now()}@exemplo.com.br`, password: PASSWORD },
      ip,
    )
    expect(last.status).toBe(200)
    await expectTooMany(
      await signup(
        { name: 'Ana Souza', email: `novo-x-${Date.now()}@exemplo.com.br`, password: PASSWORD },
        ip,
      ),
    )
  })

  test('senha recusada pela regra (D-0034) não gasta o limite de cadastros do IP', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const ip = freshIp()
    for (const password of ['12345678', 'senha123', 'curta', 'password1', 'qwerty123', '1234']) {
      const res = await signup(
        { name: 'Ana Souza', email: `fraca-${Date.now()}@exemplo.com.br`, password },
        ip,
      )
      expect(res.status).toBe(400)
    }
    const res = await signup(
      { name: 'Ana Souza', email: `boa-${Date.now()}@exemplo.com.br`, password: PASSWORD },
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
      { name: 'Ana Souza', email: `depois-${Date.now()}@exemplo.com.br`, password: PASSWORD },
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
