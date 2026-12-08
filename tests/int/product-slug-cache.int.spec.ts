import { afterEach, describe, expect, test, vi } from 'vitest'

import { getProductPage } from '@/lib/product/load'

/**
 * Achado F10 do Claude Security: o slug da página de produto vem da URL, e cada slug
 * inventado (`/produto/abc1`, `/produto/abc2`…) virava uma consulta e uma entrada no cache da
 * página. Agora o slug é conferido numa lista única dos slugs publicados (uma entrada de cache,
 * tag `catalog`): slug fora dela responde "não achado" sem consulta e sem entrada nova.
 */
const db = vi.hoisted(() => ({ find: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ find: db.find }),
}))
/** Como o cache do Next: uma entrada por chave + argumentos. */
const entries = vi.hoisted(() => new Set<string>())
vi.mock('next/cache', () => ({
  unstable_cache: <A extends unknown[], R>(fn: (...args: A) => Promise<R>, keyParts: string[]) => {
    const store = new Map<string, Promise<R>>()
    return (...args: A) => {
      const key = JSON.stringify([keyParts, args])
      entries.add(key)
      if (!store.has(key)) store.set(key, fn(...args))
      return store.get(key)!
    }
  },
}))

afterEach(() => {
  db.find.mockReset()
  entries.clear()
})

describe('getProductPage: só slug publicado chega ao cache da página', () => {
  test('slugs inventados: uma leitura (a lista), nenhuma entrada por slug', async () => {
    db.find.mockResolvedValue({ docs: [{ slug: 'vela-7-dias' }, { slug: 'guia-de-ogum' }] })
    for (const slug of ['abc1', 'abc2', 'abc3', 'vela-7-dias-x']) {
      expect(await getProductPage(slug)).toBeNull()
    }
    expect(db.find).toHaveBeenCalledTimes(1)
    expect(db.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'products',
        overrideAccess: false,
        draft: false,
        pagination: false,
        select: { slug: true },
        where: { _status: { equals: 'published' } },
      }),
    )
    expect([...entries].filter((key) => key.includes('product-page'))).toEqual([])
  })
})
