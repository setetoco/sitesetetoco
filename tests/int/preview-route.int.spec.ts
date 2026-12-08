// @vitest-environment node
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { GET as exitPreview } from '@/app/(app)/next/exit-preview/route'
import { GET } from '@/app/(app)/next/preview/route'

/**
 * Etapa 8, tarefa 14 (correção 1): a pré-visualização de rascunho
 * (`/next/preview`) só liga o modo rascunho para administrador logado. O
 * `payload.auth` devolve sempre um objeto (`{ permissions, user }`): o que
 * decide é o `user` dentro dele, e cliente (mesma coleção `users`) não entra.
 * Tarefa 14b: erro ao conferir o login também desliga o modo rascunho.
 * `/next/exit-preview` é o único jeito de desligar o modo rascunho.
 */

const SECRET = 'segredo-de-teste'
const PATH = '/produto/e2e-catalogo-15'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  logError: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ auth: mocks.auth, logger: { error: mocks.logError } }),
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ enable: mocks.enable, disable: mocks.disable }),
}))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))

const preview = (params: Record<string, string>) =>
  GET(new NextRequest(`http://localhost:3000/next/preview?${new URLSearchParams(params)}`))

const authAs = (user: null | { roles: ('admin' | 'customer')[] }) =>
  mocks.auth.mockResolvedValue({ permissions: {}, user })

beforeEach(() => {
  vi.stubEnv('PREVIEW_SECRET', SECRET)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('/next/preview', () => {
  test('PREVIEW_SECRET vazio no servidor: 403 mesmo com previewSecret vazio na URL', async () => {
    vi.stubEnv('PREVIEW_SECRET', '')
    authAs({ roles: ['admin'] })
    const response = await preview({ path: PATH, previewSecret: '' })
    expect(response.status).toBe(403)
    expect(mocks.enable).not.toHaveBeenCalled()
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  test('sem login: 403 em português e o modo rascunho não liga', async () => {
    authAs(null)
    const response = await preview({ path: PATH, previewSecret: SECRET })
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Você não tem permissão para pré-visualizar esta página.')
    expect(mocks.enable).not.toHaveBeenCalled()
    expect(mocks.disable).toHaveBeenCalledTimes(1)
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  test('cliente logado: 403 e o modo rascunho não liga', async () => {
    authAs({ roles: ['customer'] })
    const response = await preview({ path: PATH, previewSecret: SECRET })
    expect(response.status).toBe(403)
    expect(mocks.enable).not.toHaveBeenCalled()
    expect(mocks.disable).toHaveBeenCalledTimes(1)
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  test('administrador logado: liga o modo rascunho e vai para o caminho pedido', async () => {
    authAs({ roles: ['admin'] })
    await expect(preview({ path: PATH, previewSecret: SECRET })).rejects.toThrow(
      `NEXT_REDIRECT ${PATH}`,
    )
    expect(mocks.enable).toHaveBeenCalledTimes(1)
    expect(mocks.disable).not.toHaveBeenCalled()
  })

  test('erro ao conferir o login: 403, no log, e o modo rascunho é desligado', async () => {
    mocks.auth.mockRejectedValue(new Error('token inválido'))
    const response = await preview({ path: PATH, previewSecret: SECRET })
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Você não tem permissão para pré-visualizar esta página.')
    // Só o nome e o código do erro no log, nunca a mensagem (pode trazer o token).
    expect(mocks.logError.mock.calls).toEqual([
      [{ msg: 'Pré-visualização: falha ao conferir o login', errorName: 'Error', code: undefined }],
    ])
    expect(mocks.enable).not.toHaveBeenCalled()
    expect(mocks.disable).toHaveBeenCalledTimes(1)
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  test('segredo errado: 403 antes de olhar o login', async () => {
    authAs({ roles: ['admin'] })
    const response = await preview({ path: PATH, previewSecret: 'outro' })
    expect(response.status).toBe(403)
    expect(mocks.auth).not.toHaveBeenCalled()
    expect(mocks.enable).not.toHaveBeenCalled()
  })

  test('segredo com o começo certo, ou mais comprido: 403', async () => {
    authAs({ roles: ['admin'] })
    for (const previewSecret of [SECRET.slice(0, -1), `${SECRET}x`]) {
      const response = await preview({ path: PATH, previewSecret })
      expect(response.status).toBe(403)
    }
    expect(mocks.auth).not.toHaveBeenCalled()
  })

  test('sem caminho: 400 em português (pedido errado, não erro do servidor)', async () => {
    authAs({ roles: ['admin'] })
    const response = await preview({ previewSecret: SECRET })
    expect(response.status).toBe(400)
    expect(await response.text()).toBe('Falta o caminho da página na URL.')
    expect(mocks.enable).not.toHaveBeenCalled()
  })

  test('caminho para outro site: 400 em português (pedido errado, não erro do servidor)', async () => {
    authAs({ roles: ['admin'] })
    const response = await preview({ path: 'https://outro.site/x', previewSecret: SECRET })
    expect(response.status).toBe(400)
    expect(await response.text()).toBe('A pré-visualização só aceita caminhos deste site.')
    expect(mocks.enable).not.toHaveBeenCalled()
  })
})

describe('/next/exit-preview', () => {
  test('desliga o modo rascunho e avisa em português', async () => {
    const response = await exitPreview()
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('Pré-visualização desligada.')
    expect(mocks.disable).toHaveBeenCalledTimes(1)
    expect(mocks.enable).not.toHaveBeenCalled()
  })
})
