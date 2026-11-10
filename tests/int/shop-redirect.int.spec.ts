import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import ShopPage from '@/app/(app)/shop/page'
import type { CatalogData } from '@/lib/catalog/types'

/**
 * Etapa 7, tarefa 13: o link antigo do exemplo, `/shop?category=<id>`, vai de
 * vez (308, `permanentRedirect`) para `/categoria/<slug>`, com os outros
 * parâmetros na ordem canônica; id inexistente (ou que não é número) → `/shop`.
 */

const db = vi.hoisted(() => ({
  catalog: vi.fn(),
  categorySlug: vi.fn(),
  search: vi.fn(),
}))
vi.mock('@/lib/catalog/load', () => ({ getCatalog: db.catalog }))
vi.mock('@/lib/catalog/getCategorySlug', () => ({ getCategorySlug: db.categorySlug }))
vi.mock('@/lib/search/query', () => ({ searchProductIds: db.search, suggestTerm: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({}),
}))
vi.mock('@/lib/catalog/getCatalogSettings', async () => {
  const { DEFAULT_PRICE_LIMITS: limits, priceRanges: ranges } =
    await import('@/lib/catalog/settings')
  return { getCatalogSettings: async () => ({ ranges: ranges(limits), synonyms: [] }) }
})
const nav = vi.hoisted(() => ({
  permanentRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  permanentRedirect: nav.permanentRedirect,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const DATA: CatalogData = {
  items: [],
  lists: {
    categoria: [{ slug: 'velas', title: 'Velas' }],
    linha: [{ slug: 'ogum', title: 'Ogum' }],
    finalidade: [],
    material: [],
  },
}

beforeEach(() => {
  db.catalog.mockResolvedValue(DATA)
  db.search.mockResolvedValue(new Map())
})

afterEach(() => {
  vi.clearAllMocks()
  db.categorySlug.mockReset()
})

const open = (search: Record<string, string | string[]>) =>
  ShopPage({ searchParams: Promise.resolve(search) })

describe('/shop?category=<id> (link antigo do exemplo)', () => {
  test('?category=7&ordem=menor-preco → 308 para /categoria/velas?ordem=menor-preco', async () => {
    db.categorySlug.mockResolvedValue('velas')
    await expect(open({ category: '7', ordem: 'menor-preco' })).rejects.toThrow(
      'NEXT_REDIRECT /categoria/velas?ordem=menor-preco',
    )
    expect(db.categorySlug).toHaveBeenCalledWith(7)
    expect(nav.permanentRedirect).toHaveBeenCalledTimes(1)
  })

  test('outros parâmetros na ordem canônica; o category sai', async () => {
    db.categorySlug.mockResolvedValue('velas')
    await expect(
      open({ ordem: 'maior-preco', pagina: '2', category: '7', linha: 'ogum', sort: 'title' }),
    ).rejects.toThrow('NEXT_REDIRECT /categoria/velas?linha=ogum&ordem=maior-preco&pagina=2')
  })

  test('o q não vai junto: a página da categoria não busca', async () => {
    db.categorySlug.mockResolvedValue('velas')
    await expect(open({ category: '7', q: 'vela', ordem: 'menor-preco' })).rejects.toThrow(
      /^NEXT_REDIRECT \/categoria\/velas\?ordem=menor-preco$/,
    )
  })

  test('id inexistente com q → /shop?q=…: lá a busca vale', async () => {
    db.categorySlug.mockResolvedValue(null)
    await expect(open({ category: '999', q: 'vela' })).rejects.toThrow(
      /^NEXT_REDIRECT \/shop\?q=vela$/,
    )
  })

  test('slug com caractere especial vai codificado no caminho', async () => {
    db.categorySlug.mockResolvedValue('velas doces')
    await expect(open({ category: '7' })).rejects.toThrow('NEXT_REDIRECT /categoria/velas%20doces')
  })

  test('id inexistente → /shop, mantendo os outros parâmetros', async () => {
    db.categorySlug.mockResolvedValue(null)
    await expect(open({ category: '999', ordem: 'menor-preco' })).rejects.toThrow(
      'NEXT_REDIRECT /shop?ordem=menor-preco',
    )
  })

  test.each([['abc'], ['1.5'], ['-1'], [''], ['2147483648'], ['9999999999']])(
    'id %j (não é número ou passa do int4) → /shop, sem consultar o banco',
    async (category) => {
      await expect(open({ category })).rejects.toThrow(/^NEXT_REDIRECT \/shop$/)
      expect(db.categorySlug).not.toHaveBeenCalled()
    },
  )

  test('o maior id do Postgres (2147483647) ainda é consultado', async () => {
    db.categorySlug.mockResolvedValue(null)
    await expect(open({ category: '2147483647' })).rejects.toThrow(/^NEXT_REDIRECT \/shop$/)
    expect(db.categorySlug).toHaveBeenCalledWith(2147483647)
  })

  test('sem category: nenhum redirecionamento', async () => {
    await open({ ordem: 'menor-preco' })
    expect(nav.permanentRedirect).not.toHaveBeenCalled()
    expect(db.categorySlug).not.toHaveBeenCalled()
  })
})
