import { afterEach, describe, expect, test, vi } from 'vitest'

import { getCachedGlobal } from '@/lib/globals'

/**
 * Cabeçalho e rodapé leem como o visitante (`overrideAccess: false`): a Local API
 * lê com acesso total por padrão, e o `depth` preenchia a página em rascunho com o
 * slug, que virava link para um 404 no menu e no rodapé. O `depth` entra na chave do
 * cache: o mesmo global com outra profundidade é outro resultado.
 */
const db = vi.hoisted(() => ({ findGlobal: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ findGlobal: db.findGlobal }),
}))
const keys = vi.hoisted(() => [] as string[][])
vi.mock('next/cache', () => ({
  unstable_cache: <R,>(fn: () => Promise<R>, keyParts: string[]) => {
    keys.push(keyParts)
    return fn
  },
}))

afterEach(() => {
  db.findGlobal.mockReset()
  keys.length = 0
})

describe('getCachedGlobal', () => {
  test('lê como o visitante, na profundidade pedida', async () => {
    db.findGlobal.mockResolvedValue({})
    await getCachedGlobal('footer', 1)()
    expect(db.findGlobal).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'footer', depth: 1, overrideAccess: false }),
    )
  })

  test('a profundidade entra na chave do cache', () => {
    getCachedGlobal('header', 0)
    getCachedGlobal('header', 1)
    expect(keys[0]).not.toEqual(keys[1])
  })
})
