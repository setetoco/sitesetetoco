import { afterEach, describe, expect, test, vi } from 'vitest'

import { getCategorySlug } from '@/lib/catalog/getCategorySlug'

/**
 * Achado do `/code-review` (etapa 7): o id do link antigo (`/shop?category=<id>`)
 * vem da URL, então cada id diferente não pode virar uma consulta e uma
 * entrada de cache (um robô varrendo `?category=1…999999` encheria o cache).
 * O slug sai de UM mapa id → slug cacheado (tag `categories`), lido uma vez.
 */
const db = vi.hoisted(() => ({ find: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ find: db.find }),
}))
/** Como o cache do Next: uma entrada por chave + argumentos (o `vitest.setup.ts` só repassa a função). */
vi.mock('next/cache', () => ({
  unstable_cache: <A extends unknown[], R>(fn: (...args: A) => Promise<R>, keyParts: string[]) => {
    const store = new Map<string, Promise<R>>()
    return (...args: A) => {
      const key = JSON.stringify([keyParts, args])
      if (!store.has(key)) store.set(key, fn(...args))
      return store.get(key)!
    }
  },
}))

afterEach(() => {
  db.find.mockReset()
})

describe('getCategorySlug (mapa único, não uma entrada por id)', () => {
  test('ids conhecidos e desconhecidos: uma leitura do banco para todos', async () => {
    db.find.mockResolvedValue({
      docs: [
        { id: 7, slug: 'velas' },
        { id: 9, slug: 'guias' },
        { id: 11, slug: null },
      ],
    })
    expect(await getCategorySlug(7)).toBe('velas')
    expect(await getCategorySlug(9)).toBe('guias')
    expect(await getCategorySlug(11)).toBeNull()
    expect(await getCategorySlug(123456)).toBeNull()
    expect(await getCategorySlug(2_000_000_000)).toBeNull()
    expect(db.find).toHaveBeenCalledTimes(1)
    // a leitura é da lista inteira (sem `where` pelo id), só do slug, como o público lê
    expect(db.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'categories',
        overrideAccess: false,
        pagination: false,
        select: { slug: true },
      }),
    )
    expect(db.find.mock.calls[0]![0]).not.toHaveProperty('where')
  })
})
