import { act, cleanup, render, screen, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CATALOG_GRID_CLASS } from '@/components/catalog/CatalogGrid'
import { CatalogPage } from '@/components/catalog/CatalogPage'
import { RESULTS_ID, RESULTS_TITLE_ID, focusResults } from '@/components/catalog/resultsTitle'
import CategoryLoading from '@/app/(app)/categoria/[slug]/loading'
import CategoryPage, { generateMetadata } from '@/app/(app)/categoria/[slug]/page'
import type { CatalogData, CatalogItem } from '@/lib/catalog/types'

/**
 * Etapa 7, tarefa 12: a página `/categoria/[slug]` (categoria.html): caminho
 * "Você está aqui" + JSON-LD, `h1` e frase da categoria, coluna de filtros,
 * barra de resultados, grade e paginação; vazio, erro e 404; SEO (título,
 * descrição, canonical, noindex com filtro).
 */

const db = vi.hoisted(() => ({
  catalog: vi.fn(),
  description: vi.fn(),
}))
vi.mock('@/lib/catalog/load', () => ({ getCatalog: db.catalog }))
vi.mock('@/lib/catalog/getCategoryDescription', () => ({ getCategoryDescription: db.description }))
vi.mock('@/lib/catalog/getCatalogSettings', async () => {
  const { DEFAULT_PRICE_LIMITS: limits, priceRanges: ranges } =
    await import('@/lib/catalog/settings')
  return { getCatalogSettings: async () => ({ ranges: ranges(limits), synonyms: [] }) }
})
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ addItem: vi.fn() }),
}))
/**
 * No cliente, o `cache` do React não guarda nada. Aqui ele guarda por
 * argumentos (`Object.is`, como no servidor, por requisição) e cada teste
 * começa limpo: dá para provar que página e metadados leem o catálogo uma vez.
 */
const memo = vi.hoisted(() => ({ reset: () => {} }))
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  const stores = new Set<{ args: unknown[]; value: unknown }[]>()
  memo.reset = () => stores.forEach((store) => store.splice(0))
  const cache = <A extends unknown[], R>(fn: (...args: A) => R) => {
    const store: { args: unknown[]; value: R }[] = []
    stores.add(store)
    return (...args: A): R => {
      const hit = store.find(
        (entry) =>
          entry.args.length === args.length && entry.args.every((a, i) => Object.is(a, args[i])),
      )
      if (hit) return hit.value
      const value = fn(...args)
      store.push({ args, value })
      return value
    }
  }
  return { ...actual, default: { ...actual, cache }, cache }
})

beforeAll(() => {
  // O Radix Select ("Ordenar por") usa APIs de ponteiro e rolagem que o jsdom não tem.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

/** 14 velas (9 de Ogum, 5 de Oxum: 2 páginas de 12) e 1 guia; "Vazia" não tem produto. */
const vela = (id: number, linha: string): CatalogItem => ({
  id,
  slug: `vela-${id}`,
  title: `Vela ${linha === 'ogum' ? 'Ogum' : 'Oxum'} ${id}`,
  cents: 1000 + id,
  hasVariants: false,
  inStock: true,
  createdAt: `2026-10-${String(id).padStart(2, '0')}T00:00:00.000Z`,
  categoryTitle: 'Velas',
  image: { src: '/design-system/foto-exemplo.webp', alt: `Foto da vela ${id}` },
  terms: { categoria: ['velas'], linha: [linha], finalidade: [], material: [] },
})
const DATA: CatalogData = {
  items: [
    ...Array.from({ length: 9 }, (_, i) => vela(i + 1, 'ogum')),
    ...Array.from({ length: 5 }, (_, i) => vela(i + 10, 'oxum')),
    {
      ...vela(20, 'ogum'),
      title: 'Guia de Ogum',
      terms: { categoria: ['guias'], linha: ['ogum'], finalidade: [], material: [] },
    },
  ],
  lists: {
    categoria: [
      { slug: 'velas', title: 'Velas' },
      { slug: 'guias', title: 'Guias' },
      { slug: 'vazia', title: 'Vazia' },
    ],
    linha: [
      { slug: 'ogum', title: 'Ogum' },
      { slug: 'oxum', title: 'Oxum' },
    ],
    finalidade: [],
    material: [],
  },
}

beforeEach(() => {
  memo.reset()
  db.catalog.mockResolvedValue(DATA)
  db.description.mockResolvedValue('Velas de sete dias, palito e votivas.')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  db.catalog.mockReset()
  db.description.mockReset()
})

type Search = Record<string, string | string[]>
const args = (slug: string, search: Search = {}) => ({
  params: Promise.resolve({ slug }),
  searchParams: Promise.resolve(search),
})
const renderPage = async (slug = 'velas', search: Search = {}) =>
  render(await CategoryPage(args(slug, search)))
const cards = () => screen.queryAllByRole('article')

describe('topo da página', () => {
  test('caminho "Você está aqui" (Início › Velas), h1 com o nome e a frase da categoria', async () => {
    await renderPage()
    const crumb = screen.getByRole('navigation', { name: 'Você está aqui' })
    expect(within(crumb).getByRole('link', { name: 'Início' }).getAttribute('href')).toBe('/')
    const current = within(crumb).getByText('Velas')
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(current.closest('a')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([
      'Velas',
    ])
    expect(screen.getByText('Velas de sete dias, palito e votivas.').tagName).toBe('P')
  })

  test('link do caminho com área de toque de 44 × 44 px, mesmo com texto curto', async () => {
    await renderPage()
    const link = screen.getByRole('link', { name: 'Início' })
    expect(link.className).toContain('after:h-11')
    expect(link.className).toContain('after:min-w-11')
  })

  test('página e metadados leem o catálogo uma vez só na mesma requisição (React.cache)', async () => {
    await generateMetadata(args('velas'))
    render(await CategoryPage(args('velas')))
    expect(db.catalog).toHaveBeenCalledTimes(1)
    expect(db.description).toHaveBeenCalledTimes(1)
  })

  test('JSON-LD BreadcrumbList com 2 itens, em URL completa', async () => {
    const { container } = await renderPage()
    const scripts = container.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(1)
    const ld = JSON.parse(scripts[0]!.textContent!)
    expect(ld['@context']).toBe('https://schema.org')
    expect(ld['@type']).toBe('BreadcrumbList')
    expect(ld.itemListElement).toHaveLength(2)
    expect(
      ld.itemListElement.map((i: { position: number; name: string; item: string }) => [
        i.position,
        i.name,
        new URL(i.item).pathname,
      ]),
    ).toEqual([
      [1, 'Início', '/'],
      [2, 'Velas', '/categoria/velas'],
    ])
  })

  test('JSON-LD não deixa o nome fechar o <script>', async () => {
    db.catalog.mockResolvedValue({
      ...DATA,
      lists: { ...DATA.lists, categoria: [{ slug: 'velas', title: 'Velas </script><b>' }] },
    })
    const { container } = await renderPage()
    const script = container.querySelector('script[type="application/ld+json"]')!
    expect(script.innerHTML).not.toContain('</script>')
    expect(JSON.parse(script.textContent!).itemListElement[1].name).toBe('Velas </script><b>')
  })

  test.each([['   '], [''], [null]])('descrição %j: sem parágrafo vazio', async (description) => {
    db.description.mockResolvedValue(description)
    const { container } = await renderPage()
    const head = screen.getByRole('heading', { level: 1 }).closest('header')!
    expect(head.querySelector('p')).toBeNull()
    expect(container.textContent).not.toContain('Velas de sete dias')
  })
})

describe('resultados', () => {
  test('coluna de filtros, botão Filtrar, título dos resultados (foco e rolagem) e grade', async () => {
    await renderPage()
    expect(screen.getByRole('complementary', { name: 'Filtros de produtos' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Filtrar' })).toBeTruthy()
    // O título só dá o nome à seção; o alvo do foco é a seção, com anel visível.
    const title = screen.getByRole('heading', { level: 2, name: 'Lista de produtos' })
    expect(title.id).toBe(RESULTS_TITLE_ID)
    expect(title.getAttribute('tabindex')).toBeNull()
    const region = screen.getByRole('region', { name: 'Lista de produtos' })
    expect(region.id).toBe(RESULTS_ID)
    expect(region.getAttribute('tabindex')).toBe('-1')
    expect(region.className).toContain('scroll-mt-')
    expect(region.className).toContain('focus:outline-2')
    expect(region.className).toContain('focus:outline-foco')
    expect(screen.getByRole('status').textContent).toBe('14 produtos')
    // 12 por página; o guia (outra categoria) nunca entra
    expect(cards()).toHaveLength(12)
    expect(screen.queryByText('Guia de Ogum')).toBeNull()
  })

  test('focusResults() rola até a seção dos resultados e a foca (nunca o status)', async () => {
    await renderPage()
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    focusResults()
    const region = screen.getByRole('region', { name: 'Lista de produtos' })
    expect(document.activeElement).toBe(region)
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.instances[0]).toBe(region)
  })

  test('a coluna de filtros não fica presa (sticky): coluna alta esconderia opções', async () => {
    await renderPage()
    const aside = screen.getByRole('complementary', { name: 'Filtros de produtos' })
    expect(aside.className).not.toMatch(/\bsticky\b/)
    expect(aside.parentElement!.className).not.toMatch(/\bsticky\b/)
  })

  test('paginação com links: página 2 em ?pagina=2', async () => {
    await renderPage()
    const pager = screen.getByRole('navigation', { name: 'Paginação' })
    expect(within(pager).getByRole('link', { name: '2' }).getAttribute('href')).toBe(
      '/categoria/velas?pagina=2',
    )
    cleanup()
    await renderPage('velas', { pagina: '2' })
    expect(cards()).toHaveLength(2)
  })

  test('?linha=ogum → só os produtos de Ogum', async () => {
    await renderPage('velas', { linha: 'ogum' })
    expect(screen.getByRole('status').textContent).toBe('9 produtos')
    expect(cards()).toHaveLength(9)
    for (const card of cards()) expect(card.textContent).toContain('Ogum')
    expect(screen.getByRole('link', { name: 'Remover filtro Ogum' })).toBeTruthy()
  })

  test('parâmetros quebrados (?pagina=abc&preco=x&linha=a,b) → página 1 sem filtro, sem erro', async () => {
    await renderPage('velas', { pagina: 'abc', preco: 'x', linha: 'a,b' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Velas')
    expect(screen.getByRole('status').textContent).toBe('14 produtos')
    expect(cards()).toHaveLength(12)
  })

  test('filtro sem resultado: vazio com "Limpar todos os filtros", contagem segue lá', async () => {
    await renderPage('velas', { linha: 'ogum', preco: '200-mais' })
    expect(screen.getByRole('status').textContent).toBe('Nenhum produto encontrado')
    expect(screen.getByRole('link', { name: 'Limpar todos os filtros' }).getAttribute('href')).toBe(
      '/categoria/velas',
    )
    expect(cards()).toHaveLength(0)
  })

  test('a região da contagem é a mesma entre navegações (o leitor anuncia a nova)', async () => {
    const view = await renderPage()
    const status = screen.getByRole('status')
    view.rerender(await CategoryPage(args('velas', { linha: 'oxum' })))
    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toBe('5 produtos')
    view.rerender(await CategoryPage(args('velas', { linha: 'oxum', preco: '200-mais' })))
    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toBe('Nenhum produto encontrado')
  })

  test('foto do card com o sizes da grade do catálogo (3 colunas ao lado dos filtros)', async () => {
    await renderPage()
    const photo = screen.getByRole('img', { name: 'Foto da vela 14' })
    expect(photo.getAttribute('sizes')).toBe(
      '(min-width: 1280px) 286px, (min-width: 1024px) 21vw, (min-width: 768px) 30vw, 50vw',
    )
  })

  test('categoria sem produto publicado: vazio com "Ver todos os produtos" (/shop)', async () => {
    await renderPage('vazia')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Vazia')
    expect(screen.getByRole('link', { name: 'Ver todos os produtos' }).getAttribute('href')).toBe(
      '/shop',
    )
    expect(screen.queryByRole('complementary', { name: 'Filtros de produtos' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

test('CatalogPage sem base (a /shop) e sem produto: saída para a página inicial, nunca para si mesma', () => {
  render(
    <CatalogPage
      title="Todos os produtos"
      path="/shop"
      data={{ ...DATA, items: [] }}
      settings={{ ranges: [] }}
      query={{
        linha: [],
        finalidade: [],
        material: [],
        categoria: [],
        preco: null,
        emEstoque: false,
        ordem: 'relevancia',
        pagina: 1,
        q: null,
      }}
      breadcrumb={[
        { name: 'Início', href: '/' },
        { name: 'Todos os produtos', href: '/shop' },
      ]}
    />,
  )
  expect(
    screen.getByRole('link', { name: 'Voltar para a página inicial' }).getAttribute('href'),
  ).toBe('/')
})

describe('404', () => {
  test('página 3 de 2 → notFound', async () => {
    await expect(renderPage('velas', { pagina: '3' })).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('slug inexistente → notFound (página e metadados)', async () => {
    await expect(renderPage('nao-existe')).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(generateMetadata(args('nao-existe'))).rejects.toThrow('NEXT_NOT_FOUND')
    // slug inventado não vira consulta (nem entrada no cache) da descrição
    expect(db.description).not.toHaveBeenCalled()
  })
})

describe('erro ao ler o catálogo', () => {
  test('vazio de erro com "Tentar de novo" para o mesmo endereço; o erro fica no log', async () => {
    const error = new Error('banco fora do ar')
    db.catalog.mockRejectedValue(error)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderPage('velas', { linha: ['ogum', 'oxum'], pagina: '2' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Não foi possível carregar os produtos',
    )
    expect(screen.getByRole('link', { name: 'Tentar de novo' }).getAttribute('href')).toBe(
      '/categoria/velas?linha=ogum&linha=oxum&pagina=2',
    )
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[catalog]'), error)
  })

  test('"Tentar de novo" codifica o slug no endereço', async () => {
    db.catalog.mockRejectedValue(new Error('banco fora do ar'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderPage('velas doces')
    expect(screen.getByRole('link', { name: 'Tentar de novo' }).getAttribute('href')).toBe(
      '/categoria/velas%20doces',
    )
  })

  test('metadados não quebram: só noindex', async () => {
    db.catalog.mockRejectedValue(new Error('banco fora do ar'))
    expect(await generateMetadata(args('velas'))).toEqual({
      robots: { index: false, follow: true },
    })
  })
})

describe('metadados', () => {
  test('título "Velas | Loja 7 Toco", descrição da categoria, canonical sem filtro', async () => {
    const meta = await generateMetadata(args('velas'))
    expect(meta.title).toEqual({ absolute: 'Velas | Loja 7 Toco' })
    expect(meta.description).toBe('Velas de sete dias, palito e votivas.')
    expect(meta.alternates?.canonical).toBe('/categoria/velas')
    expect(meta.robots).toBeUndefined()
  })

  test.each([['   '], [null]])('descrição %j → frase padrão', async (description) => {
    db.description.mockResolvedValue(description)
    const meta = await generateMetadata(args('velas'))
    expect(meta.description).toBe('Velas na Loja 7 Toco, com envio para todo o Brasil.')
  })

  test('página 2 aponta para si mesma (?pagina=2), sem os filtros', async () => {
    expect((await generateMetadata(args('velas', { pagina: '2' }))).alternates?.canonical).toBe(
      '/categoria/velas?pagina=2',
    )
    expect(
      (await generateMetadata(args('velas', { pagina: '2', linha: 'ogum' }))).alternates?.canonical,
    ).toBe('/categoria/velas?pagina=2')
  })

  test.each([[{ linha: 'ogum' }], [{ ordem: 'menor-preco' }], [{ disp: 'em-estoque' }]])(
    '%j → noindex, follow',
    async (search) => {
      const meta = await generateMetadata(args('velas', search))
      expect(meta.robots).toEqual({ index: false, follow: true })
      expect(meta.alternates?.canonical).toBe('/categoria/velas')
    },
  )

  test('valor desconhecido (?linha=xyz) não conta como filtro: indexável', async () => {
    expect((await generateMetadata(args('velas', { linha: 'xyz' }))).robots).toBeUndefined()
  })
})

describe('carregando', () => {
  test('12 cards na grade do catálogo e "Carregando produtos…" anunciado', async () => {
    vi.useFakeTimers()
    const { container } = render(<CategoryLoading />)
    expect(container.querySelectorAll('[data-slot="card-skeleton"]')).toHaveLength(12)
    expect(container.querySelector('ul')!.className).toBe(CATALOG_GRID_CLASS)
    // Linha da frase da categoria reservada (`<p class="mt-1 text-sm">`): a página não pula ao chegar.
    expect(container.querySelector('.mb-5\\.5 > .mt-1.h-\\[1lh\\].text-sm')).not.toBeNull()
    await act(async () => {
      vi.runAllTimers()
    })
    expect(screen.getByRole('status').textContent).toBe('Carregando produtos…')
    vi.useRealTimers()
  })
})
