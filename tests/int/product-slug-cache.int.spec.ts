import { afterEach, describe, expect, test, vi } from 'vitest'

import { getProductPage } from '@/lib/product/load'

/**
 * Achado F10 do Claude Security: o slug da página de produto vem da URL, e cada slug
 * inventado (`/produto/abc1`, `/produto/abc2`…) virava uma consulta e uma entrada no cache da
 * página. Agora só slug publicado chega ao cache da página: o slug é conferido numa lista única
 * dos publicados (uma entrada de cache, tag `catalog`) e, fora dela, numa leitura sem cache (a
 * lista pode estar velha: produto criado por script, que não limpa o cache).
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
  test('slugs inventados: a lista uma vez, uma leitura sem cache cada, nenhuma entrada por slug', async () => {
    db.find.mockImplementation(async ({ where }) =>
      'and' in where ? { docs: [] } : { docs: [{ slug: 'vela-7-dias' }, { slug: 'guia-de-ogum' }] },
    )
    const invented = ['abc1', 'abc2', 'abc3', 'vela-7-dias-x']
    for (const slug of invented) {
      expect(await getProductPage(slug)).toBeNull()
    }
    expect(db.find).toHaveBeenCalledTimes(1 + invented.length)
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
    expect(db.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'products',
        overrideAccess: false,
        draft: false,
        limit: 1,
        depth: 0,
        where: { and: [{ slug: { equals: 'abc1' } }, { _status: { equals: 'published' } }] },
      }),
    )
    expect([...entries].filter((key) => key.includes('product-page'))).toEqual([])
  })

  test('produto publicado fora da lista velha (criado por script): a página abre', async () => {
    db.find.mockImplementation(async ({ where }) => {
      if (!('and' in where)) return { docs: [{ slug: 'vela-7-dias' }] }
      const slug = where.and[0].slug.equals
      return slug === 'guia-nova' ? { docs: [{ id: 9, slug }] } : { docs: [] }
    })
    await getProductPage('guia-nova')
    expect([...entries].filter((key) => key.includes('product-page'))).toEqual([
      JSON.stringify([['product-page'], ['guia-nova']]),
    ])
  })
})
