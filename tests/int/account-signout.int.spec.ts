// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as signOutRoute } from '@/app/(app)/conta/sair/route'
import { SIGN_OUT_EARLY } from '@/lib/auth/signOutCookie'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { cookieToken } from '../helpers/session'

/**
 * Passo 3.6.4: sair da conta pela rota da loja (`POST /conta/sair`). A resposta sempre vence o
 * cookie de login, também quando o servidor não acha a conta nele (o logout do Payload responde
 * 400 sem vencê-lo, e a falha do banco ao ler a sessão parece "sem conta").
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0

const login = async (email: string) => {
  const res = await handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/users/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `198.51.100.${++n}` },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  })
  return cookieToken(res)
}

async function signedIn() {
  const email = `sair-${Date.now()}-${++n}@exemplo.com.br`
  await payload.create({
    collection: 'users',
    data: { name: 'Ana', email, password: PASSWORD, roles: ['customer'] },
  })
  return { email, token: await login(email) }
}

const signOut = (
  cookie?: string,
  from: Record<string, string> = { 'Sec-Fetch-Site': 'same-origin' },
) =>
  signOutRoute(
    new Request('http://localhost:3000/conta/sair', {
      method: 'POST',
      // por padrão, a chamada da própria loja (mesma origem), como o navegador manda
      headers: { ...from, ...(cookie ? { Cookie: cookie } : {}) },
    }),
  )
/** A conta que o cookie ainda abre (`null`: nenhuma). */
const whoIs = async (token: string) =>
  (
    await payload.auth({
      headers: new Headers({ Cookie: `payload-token=${token}`, 'Sec-Fetch-Site': 'same-origin' }),
    })
  ).user

/** O `Set-Cookie` vence o cookie de login: mesmo nome, já expirado, no caminho de todo o site. */
const expectExpiredCookie = (res: Response) => {
  const cookie = res.headers.get('set-cookie') ?? ''
  expect(cookie).toMatch(/^payload-token=;/)
  expect(cookie).toMatch(/Path=\//)
  expect(cookie).toMatch(/HttpOnly/)
  const expires = cookie.match(/Expires=([^;]+)/)?.[1]
  expect(new Date(expires!).getTime()).toBeLessThan(Date.now())
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `sair-admin-${Date.now()}@exemplo.com.br`,
      password: 'senha-do-admin-123456',
      roles: ['admin'],
    },
  })
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

describe('POST /conta/sair', () => {
  test('com a sessão: sai (a sessão some da conta) e o cookie vence', async () => {
    const { email, token } = await signedIn()
    expect((await whoIs(token))?.email).toBe(email)
    const res = await signOut(`payload-token=${token}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'signedOut' })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expectExpiredCookie(res)
    expect(await whoIs(token)).toBeNull()
  })

  test('só a sessão deste aparelho sai; a de outro aparelho continua', async () => {
    const { email, token } = await signedIn()
    const other = await login(email)
    await signOut(`payload-token=${token}`)
    expect(await whoIs(token)).toBeNull()
    expect((await whoIs(other))?.email).toBe(email)
  })

  test('sem o cookie: "já tinha saído", e o cookie vence do mesmo jeito', async () => {
    const res = await signOut()
    expect(await res.json()).toEqual({ status: 'alreadyOut' })
    expectExpiredCookie(res)
  })

  test('cookie que não abre conta (token inválido): o cookie vence', async () => {
    const res = await signOut('payload-token=nao-e-um-token')
    expect(res.status).toBe(200)
    expectExpiredCookie(res)
  })

  // A estratégia do JWT do Payload engole o erro do banco: a sessão parece "sem conta". O
  // aparelho sai do mesmo jeito (o cookie vence); o log não leva o token.
  test('o banco falha ao tirar a sessão: o cookie vence, sai, e o log não leva o token', async () => {
    const { token } = await signedIn()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(payload.db, 'updateOne').mockRejectedValueOnce(
      new Error(`Failed query: update users … params: ${token}`),
    )
    const res = await signOut(`payload-token=${token}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'signedOut' })
    expectExpiredCookie(res)
    expect(logged).toHaveBeenCalled()
    expect(JSON.stringify(logged.mock.calls)).not.toContain(token)
  })

  // A resposta do pedido que o "Sair" do menu adianta pode chegar com a cliente já de volta à conta.
  describe('adiantado pelo menu', () => {
    const early = (token: string) =>
      signOut(`payload-token=${token}`, { 'Sec-Fetch-Site': 'same-origin', ...SIGN_OUT_EARLY })

    test('a sessão sai no servidor, e a resposta não mexe no login do aparelho', async () => {
      const { token } = await signedIn()
      const res = await early(token)
      expect(await res.json()).toEqual({ status: 'signedOut' })
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(await whoIs(token)).toBeNull()
    })

    // Sem isto, a aba fechada antes de a /logout abrir deixaria a conta aberta no aparelho.
    test.each([
      ['ao ler a conta', 'find'],
      ['ao tirar a sessão', 'updateOne'],
    ] as const)('o banco falha %s: o cookie vence', async (_name, operation) => {
      const { token } = await signedIn()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const down = () => Promise.reject(new Error('banco fora'))
      vi.spyOn(payload.db, operation).mockImplementation(down)
      if (operation === 'find') vi.spyOn(payload.db, 'findOne').mockImplementation(down)
      const res = await early(token)
      expect(res.status).toBe(200)
      expectExpiredCookie(res)
    })
  })

  // D-0052 (lote da parte 3, D4): outro site não tira a cliente da conta. Um formulário de outro
  // site que posta aqui é navegação de topo: o navegador aplicaria o `Set-Cookie` vencido.
  test.each<[string, Record<string, string>]>([
    ['outro site (Sec-Fetch-Site)', { 'Sec-Fetch-Site': 'cross-site' }],
    // um subdomínio (blog, ferramenta de terceiros) não é a loja
    ['outro subdomínio (same-site)', { 'Sec-Fetch-Site': 'same-site' }],
    ['outra origem, sem Sec-Fetch-Site (navegador antigo)', { Origin: 'https://golpe.example' }],
  ])('pedido de %s: 403, sem vencer o cookie, e a sessão continua', async (_, from) => {
    const { email, token } = await signedIn()
    const res = await signOut(`payload-token=${token}`, from)
    expect(res.status).toBe(403)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect((await whoIs(token))?.email).toBe(email)
  })

  test('a própria loja, com a Origin dela: sai', async () => {
    const { token } = await signedIn()
    const res = await signOut(`payload-token=${token}`, {
      'Sec-Fetch-Site': 'same-origin',
      Origin: payload.config.serverURL,
    })
    expect(res.status).toBe(200)
    expect(await whoIs(token)).toBeNull()
  })
})
