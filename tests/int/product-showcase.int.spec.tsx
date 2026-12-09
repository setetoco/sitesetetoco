import {
  cleanup,
  fireEvent,
  render as renderInPage,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ArrayField, BlocksField, Field, Tab } from 'payload'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { ProductShowcaseBlock, showcaseContent } from '@/blocks/home/ProductShowcase/Component'
import { ProductShowcase } from '@/blocks/home/ProductShowcase/config'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Pages } from '@/collections/Pages'
import { toast } from '@/components/ui/sonner'
import type { ShowcaseProduct } from '@/lib/showcase'
import type {
  HeroOrixasBlock as HeroOrixasData,
  ProductShowcaseBlock as ShowcaseData,
} from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartActionsMounted,
  cartWith,
  server,
  type CartItem,
} from '../helpers/fakeEcommerce'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 6, tarefa 10: o bloco "Mais vendidos" da home (home.html L2068–2232).
 * Título honesto pelo modo ("Destaques" no sorteio), cards reais com o carrinho
 * do plugin, cards do protótipo só no desenvolvimento e com o selo.
 */

// O carrinho é o do provider falso do plugin; as ações são as de verdade, contadas.
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))
vi.mock('@/components/Cart/useCartActions', async (importOriginal) =>
  (await import('../helpers/fakeEcommerce')).countedCartActions(await importOriginal()),
)
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ user: null }) }))
const showcase = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/showcase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/showcase')>()),
  getShowcase: () => showcase.get(),
}))

/** O jsdom não tem os observers que o Embla (carrossel do hero) usa ao montar, nem `matchMedia`. */
class FakeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  window.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
  window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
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
  server.mockReset()
  showcase.get.mockReset()
  vi.unstubAllGlobals()
})

/** A página com o provider do plugin (sem carrinho salvo), como no layout da loja. */
const render = (ui: ReactNode) => renderInPage(ui, { wrapper: FakeEcommerceProvider })

const product = (over: Partial<ShowcaseProduct> = {}): ShowcaseProduct => ({
  id: 1,
  slug: 'vela-de-teste',
  title: 'Vela de teste',
  cents: 1290,
  category: 'Velas',
  hasVariants: false,
  inStock: true,
  ...over,
})

const block = (over: Partial<ShowcaseData> = {}): ShowcaseData => ({
  blockType: 'productShowcase',
  title: 'Mais vendidos',
  tabs: true,
  viewAllLabel: 'Ver todos',
  ...over,
})

const EXAMPLE_CARDS: NonNullable<ShowcaseData['exampleCards']> = [
  {
    name: 'Cartão fictício A',
    category: 'Firmas',
    cents: 8990,
    oldCents: 10990,
    rating: 4.9,
    reviews: 214,
    badge: 'Mais vendido',
  },
  { name: 'Cartão fictício B', category: 'Velas', cents: 4990, oldCents: 6490 },
  { name: 'Cartão fictício C', category: 'Naturais', cents: 3490, stockNote: 'Restam 4 unidades' },
]

/** O que o RenderBlocks faz: decide o conteúdo uma vez e passa ao bloco. */
const view = (
  data: ShowcaseData,
  real: { mode: 'bestSellers' | 'picked'; products: ShowcaseProduct[] } | null,
  isProduction = false,
) => ProductShowcaseBlock({ ...data, content: showcaseContent(data, real, isProduction) })

describe('productShowcase: título pelo modo', () => {
  test('sorteio do dia: "Destaques" (sem afirmar vendas)', () => {
    render(view(block(), { mode: 'picked', products: [product()] })!)
    expect(screen.getByRole('heading', { level: 2, name: 'Destaques' })).toBeTruthy()
    expect(screen.queryByText('Mais vendidos')).toBeNull()
  })

  test('vendas de verdade: o título do painel ("Mais vendidos")', () => {
    render(view(block(), { mode: 'bestSellers', products: [product()] })!)
    const section = screen.getByRole('region', { name: 'Mais vendidos' })
    // âncora fixa do botão do hero
    expect(section.id).toBe('mais-vendidos')
  })

  test('espaço do protótipo (.bs { margin: 8px 0 48px })', () => {
    render(view(block(), { mode: 'picked', products: [product()] })!)
    const classes = screen.getByRole('region').className.split(' ')
    expect(classes).toEqual(expect.arrayContaining(['mt-2', 'mb-12']))
  })

  test('sem produtos (ou se a busca falhou), o bloco não aparece', () => {
    expect(view(block(), { mode: 'picked', products: [] })).toBeNull()
    expect(view(block(), null)).toBeNull()
  })

  test('"Ver todos" leva à loja', () => {
    render(view(block(), { mode: 'picked', products: [product()] })!)
    expect(screen.getByRole('link', { name: 'Ver todos' }).getAttribute('href')).toBe('/shop')
  })
})

describe('productShowcase: cards reais', () => {
  test('sem variação: "Adicionar ao carrinho" manda o produto e avisa o sucesso uma vez', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    server.mockImplementation(async (_action, item) =>
      cartWith({ id: 'nova', ...(item as object), quantity: 1 } as CartItem),
    )
    render(view(block(), { mode: 'picked', products: [product({ id: 42 })] })!)
    expect(screen.getByRole('link', { name: 'Vela de teste' }).getAttribute('href')).toBe(
      '/produto/vela-de-teste',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    await waitFor(() => expect(success).toHaveBeenCalledOnce())
    expect(success).toHaveBeenCalledWith('Item adicionado ao carrinho.')
    expect(server).toHaveBeenCalledExactlyOnceWith('create', { product: 42 }, 1)
    success.mockRestore()
  })

  test('o plugin engole o erro e o item não entra: toast de erro, nunca o de sucesso', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 1)
    server.mockRejectedValue(new Error('rede'))
    render(view(block(), { mode: 'picked', products: [product({ id: 42 })] })!)
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ao carrinho' }))
    await waitFor(() => expect(error).toHaveBeenCalledOnce())
    expect(error).toHaveBeenCalledWith('Não foi possível adicionar ao carrinho. Tente de novo.')
    expect(success).not.toHaveBeenCalled()
    success.mockRestore()
    error.mockRestore()
  })

  test('as ações do carrinho são uma só para a vitrine, nunca uma por card', () => {
    const products = [1, 2, 3].map((id) => product({ id, slug: `vela-${id}`, title: `Vela ${id}` }))
    render(view(block(), { mode: 'picked', products })!)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(cartActionsMounted.count).toBe(1)
  })

  test('com variação: link "Ver opções" para o produto, sem adicionar direto', () => {
    render(view(block(), { mode: 'picked', products: [product({ hasVariants: true })] })!)
    const link = screen.getByRole('link', { name: 'Ver opções' })
    expect(link.getAttribute('href')).toBe('/produto/vela-de-teste')
    expect(screen.queryByRole('button', { name: /Adicionar/ })).toBeNull()
    fireEvent.click(link)
    expect(server).not.toHaveBeenCalled()
  })

  test('com variação: "a partir de" antes do preço; sem variação, só o preço', () => {
    const { container } = render(
      view(block(), {
        mode: 'picked',
        products: [
          product({ id: 1, hasVariants: true, cents: 990 }),
          product({ id: 2, slug: 'vela-2', title: 'Vela 2', cents: 1290 }),
        ],
      })!,
    )
    const [withVariants, plain] = [...container.querySelectorAll('article')]
    expect(withVariants!.textContent?.replace(/\s+/g, ' ')).toContain('a partir de R$ 9,90')
    expect(plain!.textContent).not.toContain('a partir de')
  })

  test('sem estoque: "Esgotado" bloqueado, sem chamar o carrinho', () => {
    render(view(block(), { mode: 'bestSellers', products: [product({ inStock: false })] })!)
    const button = screen.getByRole('button', { name: 'Esgotado' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(server).not.toHaveBeenCalled()
  })

  test('preço em R$ e sem nota, preço antigo ou selo inventado', () => {
    const { container } = render(
      view(block(), { mode: 'picked', products: [product({ cents: 4590 })] })!,
    )
    expect(screen.getByText('R$ 45,90')).toBeTruthy()
    expect(container.textContent).not.toMatch(/Mais vendido\b|%|Restam|\(\d+\)/)
    expect(container.querySelector('[data-slot="example-seal"]')).toBeNull()
  })
})

describe('productShowcase: abas por categoria', () => {
  const products = [
    product({ id: 1, title: 'Vela A', slug: 'vela-a', category: 'Velas' }),
    product({ id: 2, title: 'Guia B', slug: 'guia-b', category: 'Guias' }),
    product({ id: 3, title: 'Vela C', slug: 'vela-c', category: 'Velas' }),
  ]

  test('"Todos" + as categorias dos cards, na ordem; escolher filtra a grade', () => {
    render(view(block(), { mode: 'picked', products })!)
    const group = screen.getByRole('group', { name: 'Filtrar por categoria' })
    const options = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(options.map((o) => o.labels?.[0]?.textContent)).toEqual(['Todos', 'Velas', 'Guias'])
    expect(options[0]!.checked).toBe(true)
    fireEvent.click(options[2]!)
    expect(screen.getByRole('link', { name: 'Guia B' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Vela A' })).toBeNull()
    fireEvent.click(options[0]!)
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  test('aba escolhida: preenchida e com o check (estado não só pela cor)', () => {
    render(view(block(), { mode: 'picked', products })!)
    const chosen = screen.getByRole('radio', { name: 'Todos' }).closest('label')!
    expect(chosen.querySelector('svg')).not.toBeNull()
    expect(chosen.className.split(' ')).toContain('bg-acao-primaria')
    expect(
      screen.getByRole('radio', { name: 'Velas' }).closest('label')!.querySelector('svg'),
    ).toBeNull()
  })

  test('em toda tela: título e "Ver todos" na 1ª linha, as abas abaixo; a ordem do Tab é a da tela', () => {
    // antes, no celular o "Ver todos" aparecia antes das abas e o Tab chegava nele depois
    // (decisão do dono, 09/12/2026: o mesmo desenho no computador)
    render(view(block(), { mode: 'picked', products })!)
    const group = screen.getByRole('group', { name: 'Filtrar por categoria' })
    const head = group.parentElement!
    const heading = within(head).getByRole('heading', { level: 2 })
    const link = screen.getByRole('link', { name: 'Ver todos' })
    // título → "Ver todos" → abas, no documento como na tela
    const after = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(heading, link)).toBe(true)
    expect(after(link, group)).toBe(true)
    // a mesma grade em toda largura (nada muda o lugar no lg)
    expect(head.className.split(' ')).toContain('grid')
    expect(head.className).not.toMatch(/\blg:(flex|grid|order|col|row)/)
    expect(link.className.split(' ')).toEqual(
      expect.arrayContaining(['col-start-2', 'row-start-1']),
    )
    expect(group.className.split(' ')).toEqual(
      expect.arrayContaining(['col-span-2', 'row-start-2', 'flex-wrap']),
    )
    expect(`${link.className} ${group.className}`).not.toMatch(
      /\blg:(order|col|row|flex-1|ml-auto)/,
    )
  })

  test('até 4 categorias nas abas (como o protótipo)', () => {
    const many = ['Firmas', 'Guias', 'Pedrarias', 'Velas', 'Pingentes'].map((category, i) =>
      product({ id: i + 1, title: `Item ${i}`, slug: `item-${i}`, category }),
    )
    render(view(block(), { mode: 'picked', products: many })!)
    expect(screen.getAllByRole('radio').map((o) => o.closest('label')!.textContent)).toEqual([
      'Todos',
      'Firmas',
      'Guias',
      'Pedrarias',
      'Velas',
    ])
  })

  test('abas desligadas no painel ou uma categoria só: sem abas', () => {
    render(view(block({ tabs: false }), { mode: 'picked', products })!)
    expect(screen.queryByRole('radio')).toBeNull()
    cleanup()
    render(view(block(), { mode: 'picked', products: [products[0]!, products[2]!] })!)
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

describe('productShowcase: exemplo do protótipo', () => {
  const example = block({ isExample: true, exampleCards: EXAMPLE_CARDS })

  test('no desenvolvimento: cards do protótipo com nota, preço antigo, desconto, estoque e selo', () => {
    render(view(example, { mode: 'picked', products: [product()] })!)
    // título do protótipo, não o do sorteio
    expect(screen.getByRole('heading', { level: 2, name: 'Mais vendidos' })).toBeTruthy()
    expect(screen.queryByText('Vela de teste')).toBeNull()
    const cards = screen.getAllByRole('article')
    expect(cards).toHaveLength(3)
    const first = within(cards[0]!)
    expect(first.getByRole('heading', { level: 3, name: 'Cartão fictício A' })).toBeTruthy()
    expect(first.getByText('Mais vendido')).toBeTruthy()
    expect(first.getByText('4,9')).toBeTruthy()
    expect(first.getByText('(214)')).toBeTruthy()
    expect(first.getByText('R$ 89,90')).toBeTruthy()
    expect(first.getByText('R$ 109,90').className).toContain('line-through')
    // sem selo próprio, o desconto vem do preço antigo: 4990 de 6490 = -23%
    expect(within(cards[1]!).getByText('-23%')).toBeTruthy()
    expect(within(cards[2]!).getByText('Restam 4 unidades')).toBeTruthy()
    for (const card of cards) {
      expect(card.querySelector('[data-slot="example-seal"]')?.textContent).toBe('EXEMPLO')
    }
    // no lugar da foto, o desenho provisório do protótipo (`.p-media`): o
    // gradiente radial creme pelos tokens com a ilustração da categoria, nunca
    // o substituto de foto que falhou (ícone de caixa + nome)
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    const art = cards[0]!.querySelector('[data-slot="example-art"]')!
    expect(art.className.split(' ')).toEqual(
      expect.arrayContaining([
        'aspect-produto',
        'bg-radial-[75%_75%_at_50%_38%]',
        'from-superficie-base',
        'to-superficie-elevada',
      ]),
    )
    const glyph = art.querySelector('svg[data-slot="illustration"]')!
    expect(glyph.getAttribute('width')).toBe('56')
    expect(glyph.getAttribute('aria-hidden')).toBe('true')
    // Firmas → taça; Velas → vela; categoria fora da lista → o heptagrama da marca
    expect(glyph.classList.contains('lucide-goblet')).toBe(true)
    expect(cards[1]!.querySelector('svg[data-slot="illustration"]')!.classList).toContain(
      'lucide-candle',
    )
    // nota com a estrela preenchida, como o protótipo (fill="currentColor")
    const star = cards[0]!.querySelector('svg path[fill="currentColor"]')
    expect(star?.getAttribute('d')).toBe('M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z')
  })

  test('cartão de exemplo com categoria fora da lista (ou sem): o heptagrama da marca', () => {
    render(
      view(
        block({
          isExample: true,
          exampleCards: [
            { name: 'Cartão fictício D', category: 'Incensos', cents: 1990 },
            { name: 'Cartão fictício E', cents: 1990 },
            // nome de propriedade de todo objeto: não é categoria da lista
            { name: 'Cartão fictício F', category: 'constructor', cents: 1990 },
          ],
        }),
        { mode: 'picked', products: [product()] },
      )!,
    )
    const glyphs = screen
      .getAllByRole('article')
      .map((card) => card.querySelector('svg[data-slot="illustration"]')!)
    expect(glyphs).toHaveLength(3)
    for (const glyph of glyphs) expect(glyph.classList.contains('lucide-heptagram')).toBe(true)
  })

  test('no desenvolvimento: o botão do protótipo avisa que é exemplo e não mexe no carrinho', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 1)
    render(view(example, { mode: 'picked', products: [product()] })!)
    const buttons = screen.getAllByRole('button', { name: 'Adicionar ao carrinho' })
    expect(buttons).toHaveLength(3)
    // marrom, como o botão do card real
    expect(buttons[0]!.className.split(' ')).toContain('bg-acao-primaria')
    // celular estreito: só "Adicionar" visível, o nome acessível completo (como o cartão real)
    expect(buttons[0]!.querySelector('.sm\\:hidden')?.textContent).toBe('Adicionar')
    expect(buttons[0]!.querySelector('.hidden.sm\\:inline')?.textContent).toBe(
      'Adicionar ao carrinho',
    )
    fireEvent.click(buttons[0]!)
    expect(success).toHaveBeenCalledWith('Este é um cartão de exemplo.')
    expect(server).not.toHaveBeenCalled()
    // os cartões de exemplo não usam o carrinho: nenhuma ação montada
    expect(cartActionsMounted.count).toBe(0)
    success.mockRestore()
  })

  test('em produção o exemplo some: ficam os produtos reais', () => {
    const { container } = render(view(example, { mode: 'picked', products: [product()] }, true)!)
    expect(screen.queryByText('Cartão fictício A')).toBeNull()
    expect(container.querySelector('[data-slot="example-seal"]')).toBeNull()
    expect(screen.getByRole('link', { name: 'Vela de teste' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Destaques' })).toBeTruthy()
  })

  test('em produção, exemplo sem produto real: o bloco não aparece', () => {
    expect(view(example, { mode: 'picked', products: [] }, true)).toBeNull()
  })
})

const hero = (): HeroOrixasData => ({
  blockType: 'heroOrixas',
  title: 'Tudo para o seu congá',
  secondaryLink: { type: 'custom', url: '/shop', label: 'Monte seu congá' },
  slides: [{ orixa: { id: 1, title: 'Oxalá', throne: 'Trono da Fé' } as never }],
})

describe('RenderBlocks: o hero acompanha a vitrine', () => {
  test('mais vendidos de verdade: "Ver mais vendidos" leva ao bloco', async () => {
    showcase.get.mockResolvedValue({ mode: 'bestSellers', products: [product()] })
    render(await RenderBlocks({ blocks: [hero(), block()] }))
    const button = screen.getByRole('link', { name: 'Ver mais vendidos' })
    expect(button.getAttribute('href')).toBe('#mais-vendidos')
    expect(document.getElementById('mais-vendidos')).not.toBeNull()
  })

  test('duas vitrines: a âncora fixa fica na primeira e cada título é do seu bloco', async () => {
    showcase.get.mockResolvedValue({ mode: 'bestSellers', products: [product()] })
    const { container } = render(await RenderBlocks({ blocks: [hero(), block(), block()] }))
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    const sections = container.querySelectorAll('section[aria-labelledby]')
    const showcases = [...sections].filter((el) => el.id.startsWith('mais-vendidos'))
    expect(showcases.map((el) => el.id)).toEqual(['mais-vendidos', 'mais-vendidos-2'])
    for (const section of showcases) {
      const title = document.getElementById(section.getAttribute('aria-labelledby')!)
      expect(section.contains(title)).toBe(true)
    }
  })

  test('sorteio: "Ver destaques"', async () => {
    showcase.get.mockResolvedValue({ mode: 'picked', products: [product()] })
    render(await RenderBlocks({ blocks: [hero(), block()] }))
    expect(screen.getByRole('link', { name: 'Ver destaques' })).toBeTruthy()
  })

  test('vitrine vazia: sem bloco e sem botão para ele', async () => {
    showcase.get.mockResolvedValue({ mode: 'picked', products: [] })
    render(await RenderBlocks({ blocks: [hero(), block()] }))
    expect(screen.queryByRole('link', { name: /Ver (destaques|mais vendidos)/ })).toBeNull()
    expect(document.getElementById('mais-vendidos')).toBeNull()
  })

  test('falha ao buscar a vitrine: a página segue sem o bloco e o erro vai para o log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    showcase.get.mockRejectedValue(new Error('banco fora'))
    render(await RenderBlocks({ blocks: [hero(), block()] }))
    expect(document.getElementById('mais-vendidos')).toBeNull()
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })

  test('página sem a vitrine não busca vendas', async () => {
    render(await RenderBlocks({ blocks: [hero()] }))
    expect(showcase.get).not.toHaveBeenCalled()
  })

  test('duas vitrines na página: o hero segue a primeira; vendas buscadas uma vez só', async () => {
    showcase.get.mockResolvedValue({ mode: 'picked', products: [product()] })
    const example = block({ isExample: true, exampleCards: EXAMPLE_CARDS })
    render(await RenderBlocks({ blocks: [hero(), example, block()] }))
    expect(screen.getByRole('link', { name: 'Ver mais vendidos' })).toBeTruthy()
    expect(
      screen.getAllByRole('heading', { level: 2, name: /Mais vendidos|Destaques/ }),
    ).toHaveLength(2)
    expect(showcase.get).toHaveBeenCalledOnce()
    cleanup()
    render(await RenderBlocks({ blocks: [hero(), block(), example] }))
    expect(screen.getByRole('link', { name: 'Ver destaques' })).toBeTruthy()
  })
})

const named = (fields: Field[], name: string): Field => {
  const found = fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`campo "${name}" não existe`)
  return found
}

describe('painel', () => {
  test('a página registra a vitrine', () => {
    const tabs = Pages.fields.find((f) => f.type === 'tabs') as { tabs: Tab[] }
    const layout = tabs.tabs
      .flatMap((t) => t.fields)
      .find((f) => 'name' in f && f.name === 'layout') as BlocksField
    expect(layout.blocks.map((b) => b.slug)).toContain('productShowcase')
  })

  test('campos da vitrine: título padrão "Mais vendidos", abas, link e cartões de exemplo', () => {
    expect(named(ProductShowcase.fields, 'title')).toMatchObject({
      type: 'text',
      defaultValue: 'Mais vendidos',
    })
    expect(named(ProductShowcase.fields, 'tabs')).toMatchObject({ type: 'checkbox' })
    expect(named(ProductShowcase.fields, 'viewAllLabel')).toMatchObject({ type: 'text' })
    expect(named(ProductShowcase.fields, 'isExample')).toMatchObject({ type: 'checkbox' })
    const cards = named(ProductShowcase.fields, 'exampleCards') as ArrayField
    // o Payload acrescenta o `id` da linha ao montar a configuração
    const names = cards.fields.flatMap((f) => ('name' in f && f.name !== 'id' ? [f.name] : []))
    expect(names).toEqual([
      'name',
      'category',
      'cents',
      'oldCents',
      'rating',
      'reviews',
      'badge',
      'stockNote',
    ])
  })
})
