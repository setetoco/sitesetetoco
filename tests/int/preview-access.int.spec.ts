// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { isAdminPreview } from '@/lib/preview/isAdminPreview'

/**
 * Etapa 8, tarefa 14b: o cookie do modo rascunho do Next (`__prerender_bypass`)
 * é o mesmo para todo mundo num build. Quem decide se a loja mostra rascunho é
 * `isAdminPreview`: cookie ligado **e** administrador logado agora (`payload.auth`
 * com os cabeçalhos do pedido). Cookie vazado, admin que saiu ou perdeu o papel,
 * ou erro ao conferir o login: nunca rascunho.
 */

const mocks = vi.hoisted(() => ({
  draft: false,
  auth: vi.fn(),
  logError: vi.fn(),
  headers: new Headers({ cookie: 'payload-token=abc' }),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ auth: mocks.auth, logger: { error: mocks.logError } }),
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: mocks.draft }),
  headers: async () => mocks.headers,
}))

const authAs = (user: null | { roles: ('admin' | 'customer')[] }) =>
  mocks.auth.mockResolvedValue({ permissions: {}, user })

beforeEach(() => {
  mocks.draft = true
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('isAdminPreview', () => {
  test('cookie ligado e administrador logado → true, conferido pelos cabeçalhos do pedido', async () => {
    authAs({ roles: ['admin'] })
    expect(await isAdminPreview()).toBe(true)
    expect(mocks.auth).toHaveBeenCalledWith({ headers: mocks.headers })
  })

  test('cookie ligado sem ninguém logado → false', async () => {
    authAs(null)
    expect(await isAdminPreview()).toBe(false)
  })

  test('cookie ligado com cliente logado → false', async () => {
    authAs({ roles: ['customer'] })
    expect(await isAdminPreview()).toBe(false)
  })

  test('cookie desligado, mesmo administrador → false, sem conferir o login', async () => {
    mocks.draft = false
    authAs({ roles: ['admin'] })
    expect(await isAdminPreview()).toBe(false)
    expect(mocks.auth).not.toHaveBeenCalled()
  })

  test('erro ao conferir o login → false, registrado no log', async () => {
    mocks.auth.mockRejectedValue(new Error('token inválido'))
    expect(await isAdminPreview()).toBe(false)
    expect(mocks.logError).toHaveBeenCalledTimes(1)
  })
})
