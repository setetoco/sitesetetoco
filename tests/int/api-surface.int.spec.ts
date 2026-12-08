// @vitest-environment node
import { existsSync } from 'node:fs'

import { getPayload } from 'payload'
import { afterEach, describe, expect, test, vi } from 'vitest'

import config from '@/payload.config'

/**
 * Superfície da API: a GraphQL do Payload fica desligada (a loja usa só a REST; P-1712) e o
 * cookie de login sai com `Secure` em produção (P-1711).
 */
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('GraphQL desligada', () => {
  test('na config e sem as rotas do template', async () => {
    const payload = await getPayload({ config })
    expect(payload.config.graphQL.disable).toBe(true)
    expect(existsSync('src/app/(payload)/api/graphql')).toBe(false)
    expect(existsSync('src/app/(payload)/api/graphql-playground')).toBe(false)
  })
})

describe('cookie de login', () => {
  test('Secure em produção; fora dela não (o dev e o e2e rodam em http://localhost)', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const prod = (await import('@/collections/Users')).Users
    expect(prod.auth).toMatchObject({ cookies: { secure: true, sameSite: 'Lax' } })

    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'development')
    const dev = (await import('@/collections/Users')).Users
    expect(dev.auth).toMatchObject({ cookies: { secure: false, sameSite: 'Lax' } })
  })
})

describe('endereço da loja no Payload', () => {
  // Sem `serverURL`, o link do "esqueci a senha" sai relativo (`/admin/reset/<token>`, que não
  // abre de um e-mail) e o cookie de login vale vindo de qualquer site (lista `csrf` vazia).
  test('serverURL é o endereço público e entra na lista csrf', async () => {
    const payload = await getPayload({ config })
    const url = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
    expect(payload.config.serverURL).toBe(url)
    expect(payload.config.csrf).toContain(url)
  })
})
