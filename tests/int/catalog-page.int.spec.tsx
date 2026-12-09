import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CatalogPage } from '@/components/catalog/CatalogPage'
import { RESULTS_ID, RESULTS_TITLE_ID, focusResults } from '@/components/catalog/resultsTitle'
import CategoryPage, { generateMetadata } from '@/app/(app)/categoria/[slug]/page'
import ShopPage, { generateMetadata as shopMetadata } from '@/app/(app)/shop/page'
import type { CatalogData, CatalogItem } from '@/lib/catalog/types'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit'

/**
 * Etapa 7, tarefa 12: a página `/categoria/[slug]` (categoria.html): caminho
 * "Você está aqui" + JSON-LD, `h1` e frase da categoria, coluna de filtros,
 * barra de resultados, grade e paginação; vazio, erro e 404; SEO (título,
 * descrição, canonical, noindex com filtro). Tarefa 13: a `/shop` (todos os
 * produtos, com o grupo Categoria). Tarefa 22: a busca `/shop?q=` (termos →
 * sinônimos → índice → relevância) e o vazio com categorias e "Você quis dizer".
 */

const db = vi.hoisted(() => ({
  catalog: vi.fn(),
  description: vi.fn(),
  search: vi.fn(),
  suggest: vi.fn(),
  /** O limite por IP da busca (`consumeLimit`). */
  limit: vi.fn(),
  /** Grupos de sinônimos do global "Catálogo". */
  synonyms: [] as string[][],
  /** O que `getPayload` entrega: a busca recebe este mesmo objeto. */
  payload: { marker: 'payload de teste' },
}))
vi.mock('@/lib/catalog/load', () => ({ getCatalog: db.catalog }))
vi.mock('@/lib/catalog/getCategoryDescription', () => ({ getCategoryDescription: db.description }))
vi.mock('@/lib/search/query', () => ({ searchProductIds: db.search, suggestTerm: db.suggest }))
vi.mock('@/lib/rateLimit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rateLimit')>()),
  consumeLimit: db.limit,
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.5' }),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => db.payload,
}))
vi.mock('@/lib/catalog/getCategorySlug', () => ({ getCategorySlug: vi.fn() }))
vi.mock('@/lib/catalog/getCatalogSettings', async () => {
  const { DEFAULT_PRICE_LIMITS: limits, priceRanges: ranges } =
    await import('@/lib/catalog/settings')
  return {
    getCatalogSettings: async () => ({ ranges: ranges(limits), synonyms: db.synonyms }),
  }
})
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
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
  db.limit.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  db.catalog.mockReset()
  db.description.mockReset()
  db.search.mockReset()
  db.suggest.mockReset()
  db.limit.mockReset()
  db.synonyms = []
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

  test('h1 com text-balance e a frase com text-pretty (sem cortar nada)', async () => {
    await renderPage()
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.parentElement!.className.split(' ')).toContain('text-balance')
    const phrase = screen.getByText('Velas de sete dias, palito e votivas.')
    expect(phrase.className.split(' ')).toContain('text-pretty')
  })

  test('link do caminho com área de toque de 44 × 44 px, mesmo com texto curto', async () => {
    await renderPage()
    const link = screen.getByRole('link', { name: 'Início' })
    expect(link.className).toContain('after:h-11')
    expect(link.className).toContain('after:min-w-11')
  })

  test('cada linha do caminho tem 44 px: a área de "Início" não cobre a 2ª linha (320 px)', async () => {
    await renderPage()
    const crumb = screen.getByRole('navigation', { name: 'Você está aqui' })
    const list = crumb.querySelector('ol')!
    const rows = Array.from(list.children)
    expect(rows).toHaveLength(2)
    // Linha de 44 px (a área de toque cabe nela), texto no meio; a lista desconta
    // os 12 px a mais em cima e embaixo, para a página não descer.
    for (const row of rows) {
      expect(row.className).toContain('min-h-11')
      expect(row.className).toContain('items-center')
    }
    expect(list.className).toContain('-my-3')
    // Margem negativa do `ol` não pode se fundir com a da `nav` (flex não funde margens).
    expect(crumb.className).toContain('flex')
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
    // Sem `tabindex` fixo: o clique do mouse no vão da lista acenderia o anel (focusResults põe e tira).
    expect(region.getAttribute('tabindex')).toBeNull()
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
    expect(region.getAttribute('tabindex')).toBe('-1')
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.instances[0]).toBe(region)
    // Ao sair (clique no vão da página: o documento segue focado), a seção volta
    // a não ser focável: o clique do mouse não acende o anel.
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    region.blur()
    expect(region.getAttribute('tabindex')).toBeNull()
  })

  test('o foco vinha de dentro da seção (link da paginação): a seção fica focada e focável', async () => {
    await renderPage()
    const region = screen.getByRole('region', { name: 'Lista de produtos' })
    const pager = screen.getByRole('navigation', { name: 'Paginação' })
    const pageTwo = within(pager).getByRole('link', { name: '2' })
    expect(region.contains(pageTwo)).toBe(true)
    pageTwo.focus()
    // o `focusout` do link borbulha até a seção: não pode soltar o `tabindex` dela
    focusResults()
    expect(document.activeElement).toBe(region)
    expect(region.getAttribute('tabindex')).toBe('-1')
  })

  test('trocar de janela ou aba não solta o foco da seção; mover o foco dentro da página, sim', async () => {
    await renderPage()
    focusResults()
    const region = screen.getByRole('region', { name: 'Lista de produtos' })
    // o navegador tira o foco do documento inteiro: `relatedTarget` nulo e `hasFocus()` falso
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    region.blur()
    expect(region.getAttribute('tabindex')).toBe('-1')
    // de volta à janela, o foco volta à seção e depois vai a outro controle
    region.focus()
    expect(document.activeElement).toBe(region)
    const other = document.createElement('button')
    document.body.append(other)
    other.focus()
    expect(region.getAttribute('tabindex')).toBeNull()
    other.remove()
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
      isProduction={false}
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

  test('filtro sem resultado e ?pagina=99 → notFound (o vazio é só da página 1)', async () => {
    await expect(
      renderPage('velas', { linha: 'ogum', preco: '200-mais', pagina: '99' }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('slug inexistente → notFound na página; a aba diz "Página não encontrada"', async () => {
    await expect(renderPage('nao-existe')).rejects.toThrow('NEXT_NOT_FOUND')
    expect(await generateMetadata(args('nao-existe'))).toEqual({ title: 'Página não encontrada' })
    // slug inventado não vira consulta (nem entrada no cache) da descrição
    expect(db.description).not.toHaveBeenCalled()
  })

  test('sem loading.tsx nas rotas do catálogo: o 404 e o 308 chegam como status HTTP', () => {
    // Um `loading.tsx` abre um Suspense em volta da página: a resposta começa (200) antes
    // de `notFound()`/`permanentRedirect()` rodarem, e o 404/308 viram "soft" (meta refresh,
    // noindex). Sem ele, a página resolve antes do status sair (docs do Next, loading.js).
    for (const route of ['categoria/[slug]', 'shop']) {
      const file = join(process.cwd(), 'src/app/(app)', route, 'loading.tsx')
      expect(existsSync(file), `${route}/loading.tsx`).toBe(false)
    }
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
    // Só nome e código do erro: a mensagem do banco repete os parâmetros da consulta.
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[catalog]'), {
      errorName: 'Error',
      code: undefined,
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('banco fora do ar')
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
    // Compartilhada no WhatsApp: a própria categoria, com a marca e o idioma da loja.
    expect(meta.openGraph).toMatchObject({
      title: 'Velas | Loja 7 Toco',
      description: 'Velas de sete dias, palito e votivas.',
      url: '/categoria/velas',
      siteName: 'Loja 7 Toco',
      locale: 'pt_BR',
    })
  })

  test.each([['   '], [null]])('descrição %j → frase padrão', async (description) => {
    db.description.mockResolvedValue(description)
    const meta = await generateMetadata(args('velas'))
    expect(meta.description).toBe('Velas na Loja 7 Toco, com envio para todo o Brasil.')
  })

  test('página 2: título da aba com a página (WCAG 2.4.2); a 1ª não tem "página 1"', async () => {
    expect((await generateMetadata(args('velas', { pagina: '2' }))).title).toEqual({
      absolute: 'Velas – página 2 | Loja 7 Toco',
    })
    expect((await generateMetadata(args('velas', { pagina: '1' }))).title).toEqual({
      absolute: 'Velas | Loja 7 Toco',
    })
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

  test('?q=xyz na categoria (que não busca) é ignorado: indexável, e os links não o carregam', async () => {
    const meta = await generateMetadata(args('velas', { q: 'xyz' }))
    expect(meta.robots).toBeUndefined()
    expect(meta.title).toEqual({ absolute: 'Velas | Loja 7 Toco' })
    await renderPage('velas', { q: 'xyz' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Velas')
    expect(cards()).toHaveLength(12)
    const pager = screen.getByRole('navigation', { name: 'Paginação' })
    expect(within(pager).getByRole('link', { name: '2' }).getAttribute('href')).toBe(
      '/categoria/velas?pagina=2',
    )
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '')
    expect(hrefs.filter((href) => href.includes('q='))).toEqual([])
  })
})

describe('/shop: todos os produtos', () => {
  const shopArgs = (search: Search = {}) => ({ searchParams: Promise.resolve(search) })
  const renderShop = async (search: Search = {}) => render(await ShopPage(shopArgs(search)))
  const aside = () => screen.getByRole('complementary', { name: 'Filtros de produtos' })
  /** Nome do `h1` e da busca, como o leitor ouve. */
  const h1 = () => screen.getByRole('heading', { level: 1 }).textContent

  test('h1 "Todos os produtos", caminho Início › Todos os produtos e o catálogo todo', async () => {
    await renderShop()
    expect(h1()).toBe('Todos os produtos')
    const crumb = screen.getByRole('navigation', { name: 'Você está aqui' })
    expect(within(crumb).getByRole('link', { name: 'Início' }).getAttribute('href')).toBe('/')
    expect(within(crumb).getByText('Todos os produtos').getAttribute('aria-current')).toBe('page')
    // velas e a guia: nenhuma categoria de base
    expect(screen.getByRole('status').textContent).toBe('15 produtos')
    expect(db.search).not.toHaveBeenCalled()
    // sem busca, o limite da busca não conta (a lista é a mesma do cache)
    expect(db.limit).not.toHaveBeenCalled()
  })

  test('grupo Categoria com as 12 categorias, na ordem do cadastro (sem o limite de 10)', async () => {
    // cadastro fora da ordem alfabética: a lista segue o cadastro
    const titles = Array.from({ length: 12 }, (_, i) => `Categoria ${String.fromCharCode(76 - i)}`)
    const categoria = titles.map((title, i) => ({ slug: `cat-${i + 1}`, title }))
    db.catalog.mockResolvedValue({
      ...DATA,
      items: categoria.map(({ slug }, i) => ({
        ...vela(i + 1, 'ogum'),
        terms: { categoria: [slug], linha: ['ogum'], finalidade: [], material: [] },
      })),
      lists: { ...DATA.lists, categoria },
    })
    await renderShop()
    const group = within(aside()).getByRole('group', { name: 'Categoria' })
    const boxes = within(group).getAllByRole('checkbox')
    expect(boxes).toHaveLength(12)
    titles.forEach((title, i) => {
      expect(within(group).getByRole('checkbox', { name: `${title}, 1 produto` })).toBe(boxes[i])
    })
  })

  test('?categoria=guias filtra pela categoria (só na /shop)', async () => {
    await renderShop({ categoria: 'guias' })
    expect(screen.getByRole('status').textContent).toBe('1 produto')
    expect(screen.getByRole('link', { name: 'Remover filtro Guias' })).toBeTruthy()
  })

  test('página e metadados leem o catálogo uma vez só na mesma requisição (React.cache)', async () => {
    db.search.mockResolvedValue(new Map([[1, 1]]))
    await shopMetadata(shopArgs({ q: 'vela' }))
    render(await ShopPage(shopArgs({ q: 'vela' })))
    expect(db.catalog).toHaveBeenCalledTimes(1)
    expect(db.search).toHaveBeenCalledTimes(1)
    expect(db.limit).toHaveBeenCalledTimes(1)
  })

  test('erro ao ler o catálogo: "Tentar de novo" para o mesmo endereço', async () => {
    db.catalog.mockRejectedValue(new Error('banco fora do ar'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderShop({ q: 'vela', pagina: '2' })
    expect(h1()).toBe('Não foi possível carregar os produtos')
    expect(screen.getByRole('link', { name: 'Tentar de novo' }).getAttribute('href')).toBe(
      '/shop?q=vela&pagina=2',
    )
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[catalog]'), {
      errorName: 'Error',
      code: undefined,
    })
    expect(JSON.stringify(log.mock.calls)).not.toContain('banco fora do ar')
  })
})

describe('/shop?q=: resultados da busca', () => {
  const shopArgs = (search: Search = {}) => ({ searchParams: Promise.resolve(search) })
  const renderShop = async (search: Search = {}) => render(await ShopPage(shopArgs(search)))
  const h1 = () => screen.getByRole('heading', { level: 1 }).textContent
  const titles = () => cards().map((card) => within(card).getByRole('heading').textContent)
  /** A busca acha as velas 1, 2 e 3 (mesma nota: a mais nova primeiro). */
  const found = () =>
    db.search.mockResolvedValue(
      new Map([
        [1, 1],
        [2, 1],
        [3, 1],
      ]),
    )
  /** Notas diferentes: a ordem da relevância (2, 3, 1) não é a dos mais novos (3, 2, 1). */
  const ranked = () =>
    db.search.mockResolvedValue(
      new Map([
        [2, 1],
        [3, 0.9],
        [1, 0.5],
      ]),
    )

  test('?q=ogun com o grupo Ogum/Ogun → "1 resultado para \'ogun\'" com a guia', async () => {
    db.synonyms = [['Ogum', 'Ogun']]
    db.search.mockResolvedValue(new Map([[20, 0.8]]))
    await renderShop({ q: 'ogun' })
    // termos → sinônimos do global → índice, com o payload da loja
    expect(db.search).toHaveBeenCalledWith(db.payload, [{ typed: 'ogun', synonyms: ['ogum'] }])
    expect(h1()).toBe("1 resultado para 'ogun'")
    expect(titles()).toEqual(['Guia de Ogum'])
    expect(db.suggest).not.toHaveBeenCalled()
  })

  test('cada busca gasta 1 do limite por IP da busca, com o payload e os cabeçalhos do pedido', async () => {
    found()
    await renderShop({ q: 'vela' })
    expect(db.limit).toHaveBeenCalledTimes(1)
    const [payload, name, headers] = db.limit.mock.calls[0]!
    expect(payload).toBe(db.payload)
    expect(name).toBe('catalogSearch')
    expect((headers as Headers).get('x-forwarded-for')).toBe('203.0.113.5')
  })

  test('só palavras vazias não é busca: o limite não conta', async () => {
    await renderShop({ q: 'de' })
    expect(db.limit).not.toHaveBeenCalled()
    expect(db.search).not.toHaveBeenCalled()
  })

  test('link antigo `?category=` com busca: redireciona sem gastar o limite', async () => {
    await expect(ShopPage(shopArgs({ category: '999', q: 'vela' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    )
    expect(db.limit).not.toHaveBeenCalled()
  })

  test('passou do limite: a frase do limite e "Tentar de novo", sem ir ao índice', async () => {
    db.limit.mockResolvedValue({ ok: false, retryAfter: 30 })
    await renderShop({ q: 'vela' })
    expect(h1()).toBe('Não foi possível carregar os produtos')
    expect(screen.getByText(TOO_MANY_REQUESTS)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Tentar de novo' }).getAttribute('href')).toBe(
      '/shop?q=vela',
    )
    expect(db.search).not.toHaveBeenCalled()
    expect(db.suggest).not.toHaveBeenCalled()
  })

  test('o que foi digitado vira termos: sem acento, maiúscula nem palavras vazias', async () => {
    found()
    await renderShop({ q: '  Vela de IEMANJÁ ' })
    expect(db.search).toHaveBeenCalledWith(db.payload, [
      { typed: 'vela', synonyms: [] },
      { typed: 'iemanja', synonyms: [] },
    ])
    expect(h1()).toBe("3 resultados para 'Vela de IEMANJÁ'")
  })

  test('mais parecido primeiro (não o mais novo); o caminho segue "Todos os produtos"', async () => {
    ranked()
    await renderShop({ q: 'vela' })
    expect(h1()).toBe("3 resultados para 'vela'")
    expect(screen.getByRole('status').textContent).toBe('3 produtos')
    expect(titles()).toEqual(['Vela Ogum 2', 'Vela Ogum 3', 'Vela Ogum 1'])
    const crumb = screen.getByRole('navigation', { name: 'Você está aqui' })
    expect(within(crumb).getByText('Todos os produtos')).toBeTruthy()
  })

  test('filtro e ordenação valem sobre o resultado: o número é o que sobra na grade', async () => {
    db.search.mockResolvedValue(
      new Map([
        [3, 1],
        [12, 0.9],
        [1, 0.5],
        [20, 0.4],
      ]),
    )
    await renderShop({ q: 'ogum', linha: 'ogum', categoria: 'velas', ordem: 'menor-preco' })
    expect(h1()).toBe("2 resultados para 'ogum'")
    expect(titles()).toEqual(['Vela Ogum 1', 'Vela Ogum 3'])
    // chip do filtro mantém a busca
    expect(screen.getByRole('link', { name: 'Remover filtro Ogum' }).getAttribute('href')).toBe(
      '/shop?q=ogum&categoria=velas&ordem=menor-preco',
    )
  })

  test('a gaveta do celular conta só os achados', async () => {
    found()
    await renderShop({ q: 'vela' })
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
    const dialog = screen.getByRole('dialog', { name: 'Filtrar' })
    expect(within(dialog).getByRole('button', { name: 'Ver 3 produtos' })).toBeTruthy()
    expect(within(dialog).queryByRole('checkbox', { name: /^Oxum/ })).toBeNull()
  })

  test.each([[{}], [{ ordem: 'menor-preco' }]])(
    'nada achado, sem filtro (%j): "Nada encontrado para \'xyz\'", categorias na ordem do cadastro e todos os produtos',
    async (extra) => {
      db.search.mockResolvedValue(new Map())
      db.suggest.mockResolvedValue(null)
      await renderShop({ q: 'xyz', ...extra })
      expect(db.suggest).toHaveBeenCalledWith(db.payload, ['xyz'])
      // o h1 não repete o vazio nem diz "0 resultados"
      expect(h1()).toBe("Nenhum resultado para 'xyz'")
      expect(
        screen.getByRole('heading', { level: 2, name: "Nada encontrado para 'xyz'" }),
      ).toBeTruthy()
      // sem "Você quis dizer", o botão cheio é "Ver todos os produtos"
      expect(screen.getByRole('link', { name: 'Ver todos os produtos' }).className).toContain(
        'bg-acao-primaria',
      )
      expect(screen.getByText('Tente outra palavra ou navegue pelas categorias.')).toBeTruthy()
      const list = screen.getByRole('list', { name: 'Categorias' })
      const links = within(list).getAllByRole('link')
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
        ['Velas', '/categoria/velas'],
        ['Guias', '/categoria/guias'],
        ['Vazia', '/categoria/vazia'],
      ])
      expect(screen.getByRole('link', { name: 'Ver todos os produtos' }).getAttribute('href')).toBe(
        '/shop',
      )
      expect(screen.queryByRole('link', { name: /Você quis dizer/ })).toBeNull()
      // "Limpar todos os filtros" levaria ao mesmo endereço
      expect(screen.queryByRole('link', { name: 'Limpar todos os filtros' })).toBeNull()
      expect(cards()).toHaveLength(0)
    },
  )

  test('categorias do vazio na ordem do cadastro (não alfabética), slug codificado', async () => {
    db.catalog.mockResolvedValue({
      ...DATA,
      lists: {
        ...DATA.lists,
        categoria: [
          { slug: 'velas', title: 'Velas' },
          { slug: 'ervas doces', title: 'Ervas' },
          { slug: 'banhos', title: 'Banhos' },
        ],
      },
    })
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue(null)
    await renderShop({ q: 'xyz' })
    const links = within(screen.getByRole('list', { name: 'Categorias' })).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/categoria/velas',
      '/categoria/ervas%20doces',
      '/categoria/banhos',
    ])
  })

  test.each([
    [{}, '/shop?q=vela'],
    [{ ordem: 'menor-preco' }, '/shop?q=vela&ordem=menor-preco'],
  ])('palavra parecida no índice (%j): "Você quis dizer \'vela\'?" → %s', async (extra, href) => {
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue('vela')
    await renderShop({ q: 'vla', ...extra })
    const link = screen.getByRole('link', { name: "Você quis dizer 'vela'?" })
    expect(link.getAttribute('href')).toBe(href)
    // a palavra sugerida é a ação mais útil: botão cheio; "Ver todos os produtos" vira contorno
    expect(link.className).toContain('bg-acao-primaria')
    expect(screen.getByRole('link', { name: 'Ver todos os produtos' }).className).toContain(
      'border-borda-enfase',
    )
  })

  test('o índice acha só ids fora do catálogo (sem preço vendável, cache velho): vazio COM "Você quis dizer"', async () => {
    db.search.mockResolvedValue(new Map([[999, 1]]))
    db.suggest.mockResolvedValue('vela')
    await renderShop({ q: 'vla' })
    expect(h1()).toBe("Nenhum resultado para 'vla'")
    expect(db.suggest).toHaveBeenCalledWith(db.payload, ['vla'])
    expect(screen.getByRole('link', { name: "Você quis dizer 'vela'?" }).getAttribute('href')).toBe(
      '/shop?q=vela',
    )
  })

  test('a sugestão mostra a grafia do cadastro (nome do produto e lista); o link continua na busca do índice', async () => {
    db.catalog.mockResolvedValue({
      ...DATA,
      // "iansã" só no nome de um produto; "miçanga" só na lista de materiais
      items: [...DATA.items, { ...vela(30, 'ogum'), title: 'Guia de Iansã' }],
      lists: { ...DATA.lists, material: [{ slug: 'micanga', title: 'Miçanga' }] },
    })
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue('iansa micanga')
    await renderShop({ q: 'iansa missanga' })
    expect(
      screen.getByRole('link', { name: "Você quis dizer 'iansã miçanga'?" }).getAttribute('href'),
    ).toBe('/shop?q=iansa+micanga')
  })

  test('com achado no catálogo, a palavra parecida não é procurada', async () => {
    found()
    await renderShop({ q: 'vela' })
    expect(db.suggest).not.toHaveBeenCalled()
  })

  test('links novos do vazio com área de toque de 44 px', async () => {
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue('vela')
    await renderShop({ q: 'vla' })
    const links = [
      screen.getByRole('link', { name: "Você quis dizer 'vela'?" }),
      ...within(screen.getByRole('list', { name: 'Categorias' })).getAllByRole('link'),
    ]
    for (const link of links) expect(link.className.split(' ')).toContain('min-h-11')
  })

  test('nenhuma categoria cadastrada: sem lista, o texto não fala delas', async () => {
    db.catalog.mockResolvedValue({ ...DATA, lists: { ...DATA.lists, categoria: [] } })
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue(null)
    await renderShop({ q: 'xyz' })
    expect(screen.queryByRole('list', { name: 'Categorias' })).toBeNull()
    expect(screen.getByText('Tente outra palavra ou veja todos os produtos da loja.')).toBeTruthy()
  })

  test.each([['de para'], ['a o e'], ['- / ?']])(
    'q só com palavras vazias (%j): não é busca, mostra todos os produtos',
    async (q) => {
      await renderShop({ q })
      expect(db.search).not.toHaveBeenCalled()
      expect(h1()).toBe('Todos os produtos')
      expect(screen.getByRole('status').textContent).toBe('15 produtos')
      expect((await shopMetadata(shopArgs({ q }))).title).toEqual({
        absolute: 'Todos os produtos | Loja 7 Toco',
      })
    },
  )

  test('termo longo quebra no h1 e no vazio (sem rolagem lateral em 320 px)', async () => {
    db.search.mockResolvedValue(new Map())
    db.suggest.mockResolvedValue(null)
    const q = 'v'.repeat(80)
    await renderShop({ q })
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.closest('.wrap-anywhere')).not.toBeNull()
    // `q` é cortado em 64 caracteres
    const empty = screen.getByRole('heading', {
      level: 2,
      name: `Nada encontrado para '${'v'.repeat(64)}'`,
    })
    expect(empty.closest('.wrap-anywhere')).not.toBeNull()
  })

  test('nada achado com filtro: o vazio dos filtros, que tira os filtros e mantém a busca', async () => {
    found()
    await renderShop({ q: 'vela', linha: 'oxum' })
    expect(h1()).toBe("Nenhum resultado para 'vela'")
    expect(screen.getByRole('link', { name: 'Limpar todos os filtros' }).getAttribute('href')).toBe(
      '/shop?q=vela',
    )
    expect(screen.queryByText("Nada encontrado para 'vela'")).toBeNull()
  })

  test.each([
    ['busca', 'search'],
    ['sugestão', 'suggest'],
  ] as const)('falha na %s: vazio de erro com "Tentar de novo"', async (_, step) => {
    db.search.mockResolvedValue(new Map())
    db[step].mockRejectedValue(new Error('banco fora do ar'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderShop({ q: 'vela' })
    expect(screen.getByRole('link', { name: 'Tentar de novo' }).getAttribute('href')).toBe(
      '/shop?q=vela',
    )
  })
})

describe('/shop: metadados', () => {
  const meta = (search: Search = {}) => shopMetadata({ searchParams: Promise.resolve(search) })

  test('título "Todos os produtos | Loja 7 Toco", canonical /shop, indexável', async () => {
    const m = await meta()
    expect(m.title).toEqual({ absolute: 'Todos os produtos | Loja 7 Toco' })
    expect(m.description).toBe('Todos os produtos da Loja 7 Toco, com envio para todo o Brasil.')
    expect(m.alternates?.canonical).toBe('/shop')
    expect(m.robots).toBeUndefined()
    expect(m.openGraph).toMatchObject({
      title: 'Todos os produtos | Loja 7 Toco',
      url: '/shop',
      siteName: 'Loja 7 Toco',
    })
  })

  test('página 2 aponta para si mesma (?pagina=2)', async () => {
    expect((await meta({ pagina: '2', categoria: 'velas' })).alternates?.canonical).toBe(
      '/shop?pagina=2',
    )
  })

  test('título da aba segue a busca e a página: "Busca: vela", "– página 2"', async () => {
    expect((await meta({ q: 'vela' })).title).toEqual({ absolute: 'Busca: vela | Loja 7 Toco' })
    expect((await meta({ pagina: '2' })).title).toEqual({
      absolute: 'Todos os produtos – página 2 | Loja 7 Toco',
    })
    expect((await meta({ q: ' vela ', pagina: '3' })).title).toEqual({
      absolute: 'Busca: vela – página 3 | Loja 7 Toco',
    })
    // canonical e noindex não mudam com o título
    const m = await meta({ q: 'vela', pagina: '2' })
    expect(m.alternates?.canonical).toBe('/shop?pagina=2')
    expect(m.robots).toEqual({ index: false, follow: true })
  })

  test.each([[{ q: 'vela' }], [{ categoria: 'velas' }], [{ ordem: 'maior-preco' }]])(
    '%j → noindex, follow',
    async (search) => {
      const m = await meta(search)
      expect(m.robots).toEqual({ index: false, follow: true })
      expect(m.alternates?.canonical).toBe('/shop')
    },
  )

  test('erro ao ler o catálogo: só noindex', async () => {
    db.catalog.mockRejectedValue(new Error('banco fora do ar'))
    expect(await meta()).toEqual({ robots: { index: false, follow: true } })
  })
})
