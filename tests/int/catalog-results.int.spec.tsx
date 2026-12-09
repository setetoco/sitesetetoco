import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CatalogGrid, NoResults } from '@/components/catalog/CatalogGrid'
import { Pagination } from '@/components/catalog/Pagination'
import { ResultsBar } from '@/components/catalog/ResultsBar'
import type { CatalogQuery } from '@/lib/catalog/params'
import type { CatalogResult } from '@/lib/catalog/query'
import type { CatalogItem } from '@/lib/catalog/types'

import {
  FakeEcommerceProvider,
  cartActionsMounted,
  cartWith,
  server,
  type CartItem,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 7, tarefa 10: lado dos resultados da categoria (`.plp-results` de
 * categoria.html): chips dos filtros ativos, contagem, "Ordenar por", grade de
 * cards e paginação; e o vazio com saída.
 */

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
// O carrinho é o do provider falso do plugin; as ações são as de verdade, contadas.
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
vi.mock('@/components/Cart/useCartActions', async (importOriginal) =>
  (await import('../helpers/fakeEcommerce')).countedCartActions(await importOriginal()),
)
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/ui/sonner', () => ({
  toast: { success: toasts.success, error: toasts.error },
}))

beforeAll(() => {
  // O Radix Select usa APIs de ponteiro e rolagem que o jsdom não tem.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  // o estoque buscado depois de uma falha: sem rede no teste
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  )
})

afterEach(() => {
  cleanup()
  router.push.mockClear()
  server.mockReset()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const PATH = '/categoria/velas'

const QUERY: CatalogQuery = {
  linha: [],
  finalidade: [],
  material: [],
  categoria: [],
  preco: null,
  emEstoque: false,
  ordem: 'relevancia',
  pagina: 1,
  q: null,
}

const RESULT: CatalogResult = {
  items: [],
  total: 8,
  page: 1,
  pageCount: 1,
  outOfRange: false,
  groups: [
    {
      key: 'linha',
      legend: 'Linha',
      options: [
        { slug: 'ogum', title: 'Ogum', count: 8, checked: true, disabled: false },
        { slug: 'oxum', title: 'Oxum', count: 1, checked: true, disabled: false },
        { slug: 'xango', title: 'Xangô', count: 0, checked: false, disabled: true },
      ],
    },
    {
      key: 'material',
      legend: 'Material',
      options: [{ slug: 'cristal', title: 'Cristal', count: 3, checked: true, disabled: false }],
    },
  ],
  prices: [
    {
      id: 'ate-50',
      label: 'Até R$ 50',
      minCents: 0,
      maxCents: 5000,
      count: 6,
      checked: true,
      disabled: false,
    },
  ],
  inStock: { count: 7, checked: true, disabled: false },
}

/** Ogum + Oxum, Cristal, até R$ 50, em estoque, com busca e página 2. */
const ACTIVE: CatalogQuery = {
  ...QUERY,
  linha: ['ogum', 'oxum'],
  material: ['cristal'],
  preco: 'ate-50',
  emEstoque: true,
  q: 'vela',
  pagina: 2,
}

const bar = (query: Partial<CatalogQuery> = {}, result: Partial<CatalogResult> = {}) =>
  render(
    <ResultsBar result={{ ...RESULT, ...result }} query={{ ...QUERY, ...query }} path={PATH} />,
  )

const hrefOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

describe('ResultsBar: chips dos filtros ativos', () => {
  test('um chip por filtro ativo, com o nome do cadastro, inclusive preço e estoque', () => {
    bar(ACTIVE)
    const list = screen.getByRole('list', { name: 'Filtros ativos' })
    const names = within(list)
      .getAllByRole('link')
      .map((link) => link.getAttribute('aria-label'))
    expect(names).toEqual([
      'Remover filtro Ogum',
      'Remover filtro Oxum',
      'Remover filtro Cristal',
      'Remover filtro Até R$ 50',
      'Remover filtro Em estoque',
    ])
    // o nome visível fica no nome acessível (WCAG 2.5.3)
    expect(screen.getByRole('link', { name: 'Remover filtro Ogum' }).textContent).toContain('Ogum')
  })

  test('chip remove só aquele valor, na ordem do cadastro, e volta à página 1', () => {
    bar(ACTIVE)
    expect(hrefOf('Remover filtro Ogum')).toBe(
      `${PATH}?q=vela&linha=oxum&material=cristal&preco=ate-50&disp=em-estoque`,
    )
    expect(hrefOf('Remover filtro Oxum')).toBe(
      `${PATH}?q=vela&linha=ogum&material=cristal&preco=ate-50&disp=em-estoque`,
    )
    expect(hrefOf('Remover filtro Até R$ 50')).toBe(
      `${PATH}?q=vela&linha=ogum&linha=oxum&material=cristal&disp=em-estoque`,
    )
    expect(hrefOf('Remover filtro Em estoque')).toBe(
      `${PATH}?q=vela&linha=ogum&linha=oxum&material=cristal&preco=ate-50`,
    )
  })

  test('"Limpar tudo" tira os filtros e mantém a busca e a ordem', () => {
    bar({ ...ACTIVE, ordem: 'menor-preco' })
    expect(hrefOf('Limpar tudo')).toBe(`${PATH}?q=vela&ordem=menor-preco`)
  })

  test('chip e "Limpar tudo" crescem com o nome (min-h-8, nunca h-8): texto em 2 linhas não vaza', () => {
    bar(ACTIVE)
    const chip = screen.getByRole('link', { name: 'Remover filtro Até R$ 50' }).className.split(' ')
    const clear = screen.getByRole('link', { name: 'Limpar tudo' }).className.split(' ')
    for (const classes of [chip, clear]) {
      expect(classes).toContain('min-h-8')
      expect(classes).not.toContain('h-8')
    }
  })

  test('a lista de chips tem role="list" (o Safari esconde a lista sem marcador)', () => {
    bar(ACTIVE)
    expect(screen.getByRole('list', { name: 'Filtros ativos' }).getAttribute('role')).toBe('list')
  })

  test('remover um chip não remonta os outros (chave estável: o leitor não perde o lugar)', () => {
    const view = bar(ACTIVE)
    const oxum = screen.getByRole('link', { name: 'Remover filtro Oxum' }).closest('li')
    view.rerender(<ResultsBar result={RESULT} query={{ ...ACTIVE, linha: ['oxum'] }} path={PATH} />)
    expect(screen.queryByRole('link', { name: 'Remover filtro Ogum' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Remover filtro Oxum' }).closest('li')).toBe(oxum)
  })

  test('sem filtro ativo: sem lista de chips e sem "Limpar tudo"', () => {
    bar({ q: 'vela' })
    expect(screen.queryByRole('list', { name: 'Filtros ativos' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Limpar tudo' })).toBeNull()
  })
})

describe('ResultsBar: contagem', () => {
  test('plural e singular, numa região de status', () => {
    bar({}, { total: 8 })
    expect(screen.getByRole('status').textContent).toBe('8 produtos')
    cleanup()
    bar({}, { total: 1 })
    expect(screen.getByRole('status').textContent).toBe('1 produto')
  })

  test('milhar em pt-BR, como o h1 da busca: "1.234 produtos"', () => {
    bar({}, { total: 1234 })
    expect(screen.getByRole('status').textContent).toBe('1.234 produtos')
  })

  test('zero: o texto do protótipo, sem "0 produtos"', () => {
    bar({}, { total: 0 })
    expect(screen.getByRole('status').textContent).toBe('Nenhum produto encontrado')
  })
})

describe('ResultsBar: botão "Filtrar" do celular', () => {
  test('o espaço do botão vem antes da contagem, na mesma linha', () => {
    render(
      <ResultsBar
        result={RESULT}
        query={QUERY}
        path={PATH}
        filterButton={<button type="button">Filtrar</button>}
      />,
    )
    const button = screen.getByRole('button', { name: 'Filtrar' })
    const status = screen.getByRole('status')
    expect(button.parentElement).toBe(status.parentElement)
    expect(button.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('ResultsBar: Ordenar por', () => {
  test('rótulo visível; mostra a ordem escolhida; as 3 ordens reais', () => {
    bar({ ordem: 'menor-preco' })
    const trigger = screen.getByRole('combobox', { name: 'Ordenar por' })
    expect(screen.getByText('Ordenar por').tagName).toBe('LABEL')
    expect(trigger.textContent).toContain('Menor preço')
    fireEvent.keyDown(trigger, { key: 'Enter' })
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Relevância', 'Menor preço', 'Maior preço'])
    // o Radix só põe aria-selected na opção com foco; a escolhida leva data-state
    expect(screen.getByRole('option', { name: 'Menor preço' }).dataset.state).toBe('checked')
    expect(screen.getByRole('option', { name: 'Relevância' }).dataset.state).toBe('unchecked')
  })

  test('escolher outra ordem navega com catalogHref (página 1, filtros mantidos)', () => {
    bar({ linha: ['ogum'], pagina: 3 })
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ordenar por' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Maior preço' }))
    expect(router.push).toHaveBeenCalledWith(`${PATH}?linha=ogum&ordem=maior-preco`, {
      scroll: false,
    })
  })
})

const item = (id: number, over: Partial<CatalogItem> = {}): CatalogItem => ({
  id,
  slug: `vela-${id}`,
  title: `Vela ${id}`,
  cents: 1000 + id,
  hasVariants: false,
  inStock: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  categoryTitle: 'Velas',
  image: { src: `/api/media/file/vela-${id}.webp`, alt: `Foto da vela ${id}` },
  terms: { linha: [], finalidade: [], material: [], categoria: ['velas'] },
  ...over,
})

/** A grade dentro do provider do plugin (sem carrinho salvo). */
const renderGrid = (ui: React.ReactElement) =>
  render(ui, {
    wrapper: ({ children }) => <FakeEcommerceProvider>{children}</FakeEcommerceProvider>,
  })

/** Clica em "Adicionar ao carrinho" do card e espera o aviso (de sucesso ou de erro). */
async function addFromCard(name: string) {
  const card = screen.getAllByRole('article').find((a) => a.textContent?.includes(name))!
  fireEvent.click(within(card).getByRole('button', { name: 'Adicionar ao carrinho' }))
  await waitFor(() =>
    expect(toasts.success.mock.calls.length + toasts.error.mock.calls.length).toBe(1),
  )
}

describe('CatalogGrid', () => {
  const twelve = Array.from({ length: 12 }, (_, i) =>
    item(i + 1, i === 1 ? { hasVariants: true, title: 'Vela com cores' } : {}),
  )

  test('uma lista com 12 cards, link para o produto', () => {
    renderGrid(<CatalogGrid items={twelve} />)
    const list = screen.getByRole('list')
    expect(list.getAttribute('role')).toBe('list') // o Safari esconde a lista sem marcador
    expect(within(list).getAllByRole('listitem')).toHaveLength(12)
    expect(within(list).getAllByRole('article')).toHaveLength(12)
    expect(screen.getByRole('link', { name: 'Vela 1' }).getAttribute('href')).toBe(
      '/produto/vela-1',
    )
  })

  test('"Velas · Oxalá" no card e, sem foto, o desenho da categoria', () => {
    const { image: _photo, ...withoutPhoto } = item(1, { categoryIcon: 'candle', line: 'Oxalá' })
    renderGrid(<CatalogGrid items={[withoutPhoto]} />)
    expect(screen.getByText('Velas · Oxalá')).toBeTruthy()
    const fallback = screen.getByRole('img', { name: 'Vela 1' })
    expect(fallback.querySelector('svg')?.classList.contains('lucide-candle')).toBe(true)
  })

  test('2 colunas no celular e 3 a partir de md (o .plp-grid do protótipo)', () => {
    renderGrid(<CatalogGrid items={twelve} />)
    const classes = screen.getByRole('list').className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['grid-cols-2', 'md:grid-cols-3']))
  })

  test('variação: "a partir de" e "Ver opções"; sem variação: botão de adicionar', () => {
    renderGrid(<CatalogGrid items={twelve} />)
    const [withVariants] = screen
      .getAllByRole('article')
      .filter((a) => a.textContent?.includes('Vela com cores'))
    expect(withVariants!.textContent?.replace(/\s+/g, ' ')).toContain('a partir de R$ 10,02')
    expect(within(withVariants!).getByRole('link', { name: 'Ver opções' })).toBeTruthy()
    const first = screen.getAllByRole('article')[0]!
    expect(first.textContent).not.toContain('a partir de')
    expect(within(first).getByRole('button', { name: 'Adicionar ao carrinho' })).toBeTruthy()
  })

  test('esgotado: botão "Esgotado" bloqueado', () => {
    renderGrid(<CatalogGrid items={[item(1, { inStock: false })]} />)
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  test('só a 1ª linha (3 cards) baixa com prioridade; o resto é lazy', () => {
    renderGrid(<CatalogGrid items={twelve.slice(0, 5)} />)
    const loading = (n: number) =>
      screen.getByRole('img', { name: `Foto da vela ${n}` }).getAttribute('loading')
    expect([1, 2, 3].map(loading)).not.toContain('lazy')
    expect(loading(4)).toBe('lazy')
    expect(loading(5)).toBe('lazy')
  })

  /**
   * Etapa 9, tarefa 11: o "Adicionar" do card passa pelas ações do carrinho
   * (`useCartActions`), que conferem pelo próprio carrinho se o item entrou.
   */
  test('"Adicionar ao carrinho" manda o produto e avisa o sucesso uma vez', async () => {
    server.mockImplementation(async (_action, item) =>
      cartWith({ id: 'nova', ...(item as object), quantity: 1 } as CartItem),
    )
    renderGrid(<CatalogGrid items={twelve.slice(0, 3)} />)
    await addFromCard('Vela 3')
    expect(server).toHaveBeenCalledExactlyOnceWith('create', { product: 3 }, 1)
    expect(toasts.success).toHaveBeenCalledExactlyOnceWith('Item adicionado ao carrinho.')
  })

  test('o plugin engole o erro e o item não entra: toast de erro, nunca o de sucesso', async () => {
    server.mockRejectedValue(new Error('rede'))
    renderGrid(<CatalogGrid items={twelve.slice(0, 3)} />)
    await addFromCard('Vela 1')
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('as ações do carrinho são uma só para a grade inteira, nunca uma por card', () => {
    renderGrid(<CatalogGrid items={twelve} />)
    expect(cartActionsMounted.count).toBe(1)
  })

  test('sem JavaScript o card não mostra "Adicionar" (noscript:hidden); "Ver opções" e "Esgotado" ficam', () => {
    renderGrid(<CatalogGrid items={[...twelve.slice(0, 2), item(20, { inStock: false })]} />)
    const hidden = (element: HTMLElement) => element.closest('[class~="noscript:hidden"]') !== null
    expect(hidden(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))).toBe(true)
    expect(hidden(screen.getByRole('link', { name: 'Ver opções' }))).toBe(false)
    expect(hidden(screen.getByRole('button', { name: 'Esgotado' }))).toBe(false)
  })
})

describe('Pagination', () => {
  const hrefFor = (n: number) => (n === 1 ? PATH : `${PATH}?pagina=${n}`)

  test('nav "Paginação" com um link por página e a atual marcada', () => {
    render(<Pagination page={2} pageCount={3} hrefFor={hrefFor} />)
    const nav = screen.getByRole('navigation', { name: 'Paginação' })
    const current = within(nav).getByRole('link', { name: '2' })
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(within(nav).getByRole('link', { name: '1' }).getAttribute('aria-current')).toBeNull()
    expect(within(nav).getByRole('link', { name: '3' }).getAttribute('href')).toBe(
      `${PATH}?pagina=3`,
    )
    expect(hrefOf('Página anterior')).toBe(PATH)
    expect(hrefOf('Próxima página')).toBe(`${PATH}?pagina=3`)
  })

  test('nas pontas, "anterior"/"próxima" viram texto, sem link', () => {
    render(<Pagination page={1} pageCount={3} hrefFor={hrefFor} />)
    expect(screen.queryByRole('link', { name: 'Página anterior' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Próxima página' })).toBeTruthy()
    cleanup()
    render(<Pagination page={3} pageCount={3} hrefFor={hrefFor} />)
    expect(screen.queryByRole('link', { name: 'Próxima página' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Página anterior' })).toBeTruthy()
  })

  test('uma página só: sem paginação', () => {
    render(<Pagination page={1} pageCount={1} hrefFor={hrefFor} />)
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})

describe('Vazio com filtros', () => {
  test('título do protótipo e a saída "Limpar todos os filtros" (mantém a busca)', () => {
    render(<NoResults query={ACTIVE} path={PATH} />)
    expect(screen.getByRole('heading', { name: 'Nenhum produto com esses filtros' })).toBeTruthy()
    expect(hrefOf('Limpar todos os filtros')).toBe(`${PATH}?q=vela`)
  })
})
