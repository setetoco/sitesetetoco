// @vitest-environment node
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { cookieToken } from '../helpers/session'

/**
 * A chave da sessão viaja só no cookie de login, que o código da página não lê (`HttpOnly`).
 * Nenhuma resposta da `/api/users` a repete no corpo.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let email: string
let n = 0

const api = (method: string, path: string, init: { body?: unknown; token?: string } = {}) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/users${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin',
        'x-forwarded-for': `198.51.100.${++n}`,
        ...(init.token ? { Cookie: `payload-token=${init.token}` } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    }),
  })

/** O corpo não leva a chave, nem numa propriedade nem solta no meio do texto. */
const expectNoToken = (body: unknown, token: string) => {
  expect(body).not.toHaveProperty('token')
  expect(body).not.toHaveProperty('refreshedToken')
  expect(JSON.stringify(body)).not.toContain(token)
}

beforeAll(async () => {
  payload = await getPayload({ config })
  // O admin nasce antes da cliente.
  await payload.create({
    collection: 'users',
    data: {
      email: `chave-admin-${Date.now()}@exemplo.com.br`,
      password: 'senha-do-admin-123456',
      roles: ['admin'],
    },
  })
  email = `chave-${Date.now()}@exemplo.com.br`
  await payload.create({
    collection: 'users',
    data: { name: 'Ana Souza', email, password: PASSWORD, roles: ['customer'] },
  })
})
afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

// O `auth` do Payload engole a falha do banco e diz "sem conta": a cliente logada veria "Entrar"
// no checkout. Com erro na resposta, a tela tenta de novo (`AuthProvider`).
describe('"quem sou eu" com o banco fora', () => {
  const down = () => Promise.reject(new Error('banco fora'))
  const stop = () => [
    vi.spyOn(payload.db, 'find').mockImplementation(down),
    vi.spyOn(payload.db, 'findOne').mockImplementation(down),
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined),
  ]

  test('com o cookie de login: erro, nunca "sem conta"', async () => {
    const token = cookieToken(await api('POST', '/login', { body: { email, password: PASSWORD } }))
    stop()
    const res = await api('GET', '/me', { token })
    vi.restoreAllMocks()
    expect(res.ok).toBe(false)
    expect(res.status).toBeGreaterThanOrEqual(500)
    expect(await res.json()).not.toHaveProperty('user')
  })

  test('a falha passou entre as duas leituras: erro, para a tela perguntar de novo', async () => {
    const token = cookieToken(await api('POST', '/login', { body: { email, password: PASSWORD } }))
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    vi.spyOn(payload.db, 'findOne').mockImplementationOnce(down)
    const res = await api('GET', '/me', { token })
    vi.restoreAllMocks()
    expect(res.status).toBe(503)
  })

  test('sem cookie de login: "sem conta", sem ir ao banco', async () => {
    const [find, findOne] = stop()
    const res = await api('GET', '/me')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: null })
    expect(find).not.toHaveBeenCalled()
    expect(findOne).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  test('cookie que não abre conta, com o banco no ar: "sem conta"', async () => {
    const res = await api('GET', '/me', { token: 'nao-e-um-token' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: null })
  })
})

describe('a chave da sessão não volta no corpo da resposta', () => {
  test('login: a chave vai só no cookie, fechado para o código da página', async () => {
    const res = await api('POST', '/login', { body: { email, password: PASSWORD } })
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toMatch(/^payload-token=[^;]+;.*HttpOnly/)
    const body = (await res.json()) as { user?: { email?: string } }
    expect(body.user?.email).toBe(email)
    expectNoToken(body, cookieToken(res))
  })

  test('"quem sou eu" e a sessão renovada', async () => {
    const token = cookieToken(await api('POST', '/login', { body: { email, password: PASSWORD } }))
    const me = await api('GET', '/me', { token })
    const meBody = (await me.json()) as { user?: { email?: string } }
    expect(meBody.user?.email).toBe(email)
    expectNoToken(meBody, token)

    const renewed = await api('POST', '/refresh-token', { token })
    expect(renewed.status).toBe(200)
    expectNoToken(await renewed.json(), cookieToken(renewed))
  })

  test('senha nova pelo link', async () => {
    const reset = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
    })
    const res = await api('POST', '/reset-password', {
      body: { token: reset, password: 'senha-nova-do-link-1' },
    })
    expect(res.status).toBe(200)
    expectNoToken(await res.json(), cookieToken(res))
  })

  test('a Local API também não devolve', async () => {
    const result = await payload.login({
      collection: 'users',
      data: { email, password: 'senha-nova-do-link-1' },
    })
    expect(result.user?.email).toBe(email)
    expect(result).not.toHaveProperty('token')
  })
})
