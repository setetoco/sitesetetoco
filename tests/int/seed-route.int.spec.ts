// @vitest-environment node
import { revalidatePath, revalidateTag } from 'next/cache'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { POST } from '@/app/(app)/next/seed/route'

/**
 * Etapa 6, tarefa 12: o botão "Carregar dados de exemplo" do painel chama esta
 * rota. O seed grava com `disableRevalidate` (fora do Next, revalidar lança
 * erro), então é a rota que limpa o cache do que o seed mexe: cabeçalho,
 * rodapé, categorias, vitrine e a home. Só depois do seed dar certo.
 */

const mocks = vi.hoisted(() => ({
  seed: vi.fn(),
  user: { id: 1, roles: ['admin'] } as unknown,
  error: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({
  getPayload: async () => ({
    auth: async () => ({ user: mocks.user }),
    logger: { error: mocks.error },
  }),
  createLocalReq: async () => ({}),
}))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/endpoints/seed', () => ({ seed: mocks.seed }))

const tag = vi.mocked(revalidateTag)
const path = vi.mocked(revalidatePath)

afterEach(() => {
  vi.clearAllMocks()
  mocks.user = { id: 1, roles: ['admin'] }
})

describe('rota do seed: cache depois dos dados de exemplo', () => {
  test('depois do seed, limpa cabeçalho, rodapé, categorias, vitrine e a home', async () => {
    const response = await POST()
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ success: true })
    expect(mocks.seed).toHaveBeenCalledTimes(1)

    expect(tag.mock.calls).toEqual([
      ['global_header', 'max'],
      ['global_footer', 'max'],
      ['categories', 'max'],
      ['home-showcase', { expire: 0 }],
    ])
    expect(path.mock.calls).toEqual([['/']])
    // só depois do seed gravar
    const seededAt = mocks.seed.mock.invocationCallOrder[0]!
    for (const order of [...tag.mock.invocationCallOrder, ...path.mock.invocationCallOrder]) {
      expect(order).toBeGreaterThan(seededAt)
    }
  })

  test('seed com erro: 500 e nada é limpo (o cache antigo segue valendo)', async () => {
    mocks.seed.mockRejectedValueOnce(new Error('falhou'))
    const response = await POST()
    expect(response.status).toBe(500)
    expect(mocks.error).toHaveBeenCalledTimes(1)
    expect(tag).not.toHaveBeenCalled()
    expect(path).not.toHaveBeenCalled()
  })

  test('sem admin: 403 e nem o seed roda', async () => {
    mocks.user = { id: 2, roles: ['customer'] }
    const response = await POST()
    expect(response.status).toBe(403)
    expect(mocks.seed).not.toHaveBeenCalled()
    expect(tag).not.toHaveBeenCalled()
  })
})
