import { act, cleanup, render, screen, within } from '@testing-library/react'
import { revalidatePath } from 'next/cache'
import type {
  ArrayField,
  BlocksField,
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  Field,
  Payload,
  Tab,
  UploadField,
} from 'payload'
import { getPayload } from 'payload'
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CategoryIconsBlock } from '@/blocks/home/CategoryIcons/Component'
import { FeatureCardsBlock } from '@/blocks/home/FeatureCards/Component'
import { HeroOrixasBlock, heroPrimaryLabel } from '@/blocks/home/HeroOrixas/Component'
import { HeroOrixas } from '@/blocks/home/HeroOrixas/config'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Orixas } from '@/collections/Orixas'
import { Pages } from '@/collections/Pages'
import { orixas as seedOrixas } from '@/endpoints/seed/home'
import { formatBRL } from '@/lib/locale'
import type {
  FeatureCardsBlock as FeatureCardsData,
  HeroOrixasBlock as HeroOrixasData,
  Media,
  Orixa,
  Page,
  Product,
} from '@/payload-types'
import config from '@/payload.config'
import type { NavCategory } from '@/lib/catalog/getCategories'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 6, tarefa 9: os três blocos do topo da home (docs/prototypes/home.html
 * L1860–2066): fileira de categorias, hero com o carrossel dos Orixás e os
 * cartões de destaque. Bloco sem dados não aparece; exemplo nunca em produção.
 */

const categories = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/catalog/getCategories', () => ({ getCategories: () => categories.get() }))
// a vitrine (tarefa 10) busca vendas e produtos no banco: aqui, só o que o hero precisa
const showcase = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/showcase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/showcase')>()),
  getShowcase: () => showcase.get(),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => ({}) }))
// os cartões de destaque leem o "a partir de" do catálogo cacheado (o produto populado
// traz só as 10 primeiras variações do join); o teste do banco liga o original de volta
const catalog = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/lib/catalog/load', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/catalog/load')>()),
  getCatalog: () => catalog.get(),
}))
const SHOWN = {
  id: 1,
  slug: 'vela',
  title: 'Vela',
  cents: 1290,
  hasVariants: false,
  inStock: true,
}

/** O jsdom não tem os observers que o Embla usa ao montar, nem `matchMedia`. */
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
  // Nome de nuvem fictício: o teste só confere a URL.
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

afterEach(() => {
  cleanup()
  categories.get.mockReset()
  catalog.get.mockReset()
})

const CATEGORIES: NavCategory[] = [
  { id: 3, title: 'Firmas', slug: 'firmas', icon: 'goblet', href: '/categoria/firmas' },
  { id: 4, title: 'Velas', slug: 'velas', icon: 'candle', href: '/categoria/velas' },
]

describe('categoryIcons: fileira de categorias', () => {
  test('sem categorias, o bloco não aparece', async () => {
    categories.get.mockResolvedValue([])
    expect(
      await CategoryIconsBlock({ blockType: 'categoryIcons', title: 'Categorias populares' }),
    ).toBeNull()
  })

  test('falha ao buscar as categorias: o bloco some e o erro vai para o log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    categories.get.mockRejectedValue(new Error('banco fora'))
    expect(await CategoryIconsBlock({ blockType: 'categoryIcons' })).toBeNull()
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })

  test('título, "Ver todas" para a loja e um link por categoria', async () => {
    categories.get.mockResolvedValue(CATEGORIES)
    render(
      (await CategoryIconsBlock({
        blockType: 'categoryIcons',
        title: 'Categorias populares',
        viewAllLabel: 'Ver todas',
      }))!,
    )
    const section = screen.getByRole('region', { name: 'Categorias populares' })
    const heading = within(section).getByRole('heading', { level: 2 })
    expect(heading.textContent).toBe('Categorias populares')
    // a região é nomeada pelo próprio título (padrão do protótipo), sem repetir o texto
    expect(heading.id).toBeTruthy()
    expect(section.getAttribute('aria-labelledby')).toBe(heading.id)
    expect(section.hasAttribute('aria-label')).toBe(false)
    expect(within(section).getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe(
      '/shop',
    )
    const list = within(section).getByRole('list')
    const links = within(list).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Firmas', '/categoria/firmas'],
      ['Velas', '/categoria/velas'],
    ])
  })

  test('o desenho da categoria em 32 px no disco (o protótipo usa 34; 24 ficava pequeno)', async () => {
    categories.get.mockResolvedValue(CATEGORIES)
    render((await CategoryIconsBlock({ blockType: 'categoryIcons', title: 'Categorias' }))!)
    const svg = within(screen.getByRole('list')).getAllByRole('link')[0]!.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('32')
  })

  test('espaço do protótipo: 4/8 px acima (celular/computador) e 8 px abaixo da fileira', async () => {
    categories.get.mockResolvedValue(CATEGORIES)
    render((await CategoryIconsBlock({ blockType: 'categoryIcons', title: 'Categorias' }))!)
    const section = screen.getByRole('region', { name: 'Categorias' })
    expect(section.className.split(' ')).toEqual(
      expect.arrayContaining(['pt-1', 'lg:pt-2', 'pb-2']),
    )
  })
})

const orixa = (id: number, title: string, throne: string | null): Orixa => ({
  id,
  title,
  throne,
  createdAt: '2026-11-04T00:00:00.000Z',
  updatedAt: '2026-11-04T00:00:00.000Z',
})

const photo = (publicId: string, alt: string) =>
  ({ id: 90, alt, cloudinaryPublicId: publicId }) as unknown as Media

const hero = (overrides: Partial<HeroOrixasData> = {}): HeroOrixasData => ({
  blockType: 'heroOrixas',
  kicker: '7 Toco · Artigos de Umbanda',
  title: 'Tudo para o seu axé, em um só lugar',
  text: 'Firmas, guias, ervas, velas e pedras selecionadas com cuidado — para todas as linhas.',
  secondaryLink: { type: 'custom', url: '/shop', label: 'Monte seu congá' },
  slides: [
    { orixa: orixa(4, 'Oxóssi', 'Trono do Conhecimento'), image: photo('loja/oxossi', 'Oxóssi') },
    { orixa: orixa(6, 'Iansã', 'Trono da Lei e do Tempo') },
  ],
  ...overrides,
})

const noShowcase = { hasShowcase: false, showcaseMode: 'picked' } as const

describe('heroOrixas: texto fixo + carrossel dos Orixás', () => {
  test('sem título ou sem slide (ou com o Orixá apagado), o bloco não aparece', () => {
    expect(HeroOrixasBlock({ ...hero({ title: '' }), ...noShowcase })).toBeNull()
    expect(HeroOrixasBlock({ ...hero({ slides: [] }), ...noShowcase })).toBeNull()
    expect(HeroOrixasBlock({ ...hero({ slides: null }), ...noShowcase })).toBeNull()
    // relação sem dados (Orixá apagado ou não populado): o slide não tem rótulo
    expect(HeroOrixasBlock({ ...hero({ slides: [{ orixa: 4 }] }), ...noShowcase })).toBeNull()
  })

  test('o título é o único h1', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    const h1 = screen.getAllByRole('heading', { level: 1 })
    expect(h1).toHaveLength(1)
    expect(h1[0]!.textContent).toBe('Tudo para o seu axé, em um só lugar')
  })

  test('cada slide mostra o nome do Orixá e o Trono do cadastro', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    const slides = screen.getAllByRole('group', { hidden: true })
    expect(slides.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Oxóssi, Trono do Conhecimento',
      'Iansã, Trono da Lei e do Tempo',
    ])
    // sem foto: o desenho provisório com nome e Trono
    expect(slides[1]!.textContent).toContain('Iansã')
    expect(slides[1]!.textContent).toContain('Trono da Lei e do Tempo')
  })

  test('1º slide com foto baixa com prioridade (LCP); os outros, sob demanda', () => {
    render(
      HeroOrixasBlock({
        ...hero({
          slides: [
            {
              orixa: orixa(4, 'Oxóssi', 'Trono do Conhecimento'),
              image: photo('loja/a', 'Oxóssi'),
            },
            {
              orixa: orixa(6, 'Iansã', 'Trono da Lei e do Tempo'),
              image: photo('loja/b', 'Iansã'),
            },
          ],
        }),
        ...noShowcase,
      }),
    )
    const first = screen.getByRole('img', { name: 'Oxóssi' })
    expect(first.tagName).toBe('IMG')
    expect(first.getAttribute('loading')).not.toBe('lazy')
    expect(screen.getByRole('img', { name: 'Iansã', hidden: true }).getAttribute('loading')).toBe(
      'lazy',
    )
    // o sinal real do preload do next/image: <link rel="preload" as="image"> no <head>,
    // com o srcset e o sizes da 1ª foto; a 2ª não ganha link
    const preloads = Array.from(
      document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]'),
    )
    const [link, ...others] = preloads.filter((l) =>
      l.getAttribute('imagesrcset')?.includes('loja/a'),
    )
    expect(link).toBeDefined()
    expect(others).toHaveLength(0)
    expect(link!.getAttribute('imagesizes')).toBe(
      '(min-width: 1280px) 630px, (min-width: 1024px) 54vw, 100vw',
    )
    expect(preloads.some((l) => l.getAttribute('imagesrcset')?.includes('loja/b'))).toBe(false)
  })

  test('foto do slide: preenche a caixa e o Cloudinary corta no ponto de interesse', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    const img = screen.getByRole('img', { name: 'Oxóssi' })
    const src = img.getAttribute('src')!
    expect(src).toContain('c_fill')
    expect(src).toContain('g_auto')
    expect(img.className).toContain('object-cover')
    expect(img.getAttribute('sizes')).toBe(
      '(min-width: 1280px) 630px, (min-width: 1024px) 54vw, 100vw',
    )
  })

  test('o carrossel tem o botão "Pausar"', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy()
  })

  test('"Pausar" é botão de ícone discreto (44 px, redondo, fundo escuro próprio): não disputa com o hero e segue visível sobre foto clara', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    const pause = screen.getByRole('button', { name: 'Pausar' })
    // o nome vem do aria-label; o texto não aparece
    expect(pause.textContent?.trim()).toBe('')
    expect(pause.className.split(' ')).toEqual(
      expect.arrayContaining([
        'size-11',
        'rounded-pill',
        'border-borda-sobre-inverso',
        'bg-superficie-inversa',
      ]),
    )
    expect(pause.className).not.toMatch(/\bbg-superficie-cartao\b/)
  })

  test('título do protótipo: 24 px no celular, 30 px no lg e 40 px no xl (clamp 26–40 de home.html)', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    expect(screen.getByRole('heading', { level: 1 }).className.split(' ')).toEqual(
      expect.arrayContaining(['text-2xl', 'lg:text-3xl', 'xl:text-4xl']),
    )
  })

  test('botão principal em pílula, como o `.hero-cta` do protótipo', () => {
    render(HeroOrixasBlock({ ...hero(), hasShowcase: true, showcaseMode: 'picked' }))
    expect(screen.getByRole('link', { name: 'Ver destaques' }).className.split(' ')).toContain(
      'rounded-pill',
    )
  })

  test('sem o bloco de produtos na página, o botão principal não aparece; o link secundário sim', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    expect(screen.queryByRole('link', { name: /Ver destaques|Ver mais vendidos/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Monte seu congá' }).getAttribute('href')).toBe('/shop')
  })

  test('com o bloco de produtos, o botão principal leva a ele com o rótulo do modo', () => {
    render(HeroOrixasBlock({ ...hero(), hasShowcase: true, showcaseMode: 'picked' }))
    expect(screen.getByRole('link', { name: 'Ver destaques' }).getAttribute('href')).toBe(
      '#mais-vendidos',
    )
  })

  test('o destino do botão principal não é editável no painel (sempre o bloco de produtos)', () => {
    const names = HeroOrixas.fields.map((f) => ('name' in f ? f.name : f.type))
    expect(names).not.toContain('primaryLink')
    expect(names).toContain('secondaryLink')
  })

  test('espaço do protótipo: 20 px entre o hero e os cartões', () => {
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    expect(screen.getByRole('region', { name: 'Destaque da loja' }).className.split(' ')).toContain(
      'mb-5',
    )
  })

  test('colunas que podem encolher: os 12 slides lado a lado não espremem nem cortam o texto', () => {
    // sem minmax(0, …), a coluna mede o conteúdo mínimo do carrossel (a fila de slides)
    render(HeroOrixasBlock({ ...hero(), ...noShowcase }))
    const grid = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement!
    expect(grid.className.split(' ')).toEqual(
      expect.arrayContaining([
        'grid-cols-[minmax(0,1fr)]',
        'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]',
      ]),
    )
  })

  test('rótulo do botão principal: sem afirmação inventada no sorteio', () => {
    expect(heroPrimaryLabel('bestSellers')).toBe('Ver mais vendidos')
    expect(heroPrimaryLabel('picked')).toBe('Ver destaques')
  })
})

describe('heroOrixas: troca dos slides', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    // O jsdom não tem layout: cada slide ganha 100 px, um ao lado do outro, para o
    // Embla achar uma posição por slide (ele mede pelo layout, não pelo transform).
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset.slot !== 'carousel-item') return 0
      return Array.from(this.parentElement!.children).indexOf(this) * 100
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('a cada 6 s o slide seguinte aparece por opacidade e a foto do próximo entra no HTML', async () => {
    // sem CSS, o jsdom devolve margem '' e o Embla faria NaN: só na montagem
    const style = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation(
        () => ({ getPropertyValue: () => '0px' }) as unknown as CSSStyleDeclaration,
      )
    render(
      HeroOrixasBlock({
        ...hero({
          slides: [
            { orixa: orixa(1, 'Oxalá', 'Trono da Fé'), image: photo('loja/a', 'Oxalá') },
            { orixa: orixa(2, 'Logunan', 'Trono da Religião'), image: photo('loja/b', 'Logunan') },
            { orixa: orixa(3, 'Ogum', 'Trono da Lei'), image: photo('loja/c', 'Ogum') },
          ],
        }),
        ...noShowcase,
      }),
    )
    style.mockRestore()
    const slides = screen.getAllByRole('group', { hidden: true })
    expect(slides[0]!.className).toContain('opacity-100')
    expect(slides[1]!.getAttribute('aria-hidden')).toBe('true')
    expect(slides[1]!.className).toContain('opacity-0')
    // a 3ª foto ainda não foi pedida
    expect(slides[2]!.querySelector('img')).toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(6100)
    })
    expect(slides[0]!.getAttribute('aria-hidden')).toBe('true')
    expect(slides[1]!.hasAttribute('aria-hidden')).toBe(false)
    expect(slides[1]!.className).toContain('opacity-100')
    expect(slides[2]!.querySelector('img')).not.toBeNull()
  })

  test('um slide só: nada gira, então não há botão de pausa', () => {
    render(
      HeroOrixasBlock({
        ...hero({ slides: [{ orixa: orixa(1, 'Oxalá', 'Trono da Fé') }] }),
        ...noShowcase,
      }),
    )
    expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull()
    expect(screen.getByRole('group').getAttribute('aria-label')).toBe('Oxalá, Trono da Fé')
  })
})

const product = (overrides: Partial<Product> = {}) =>
  ({
    id: 7,
    title: 'Kit firmas',
    slug: 'kit-firmas',
    _status: 'published',
    priceInBRLEnabled: true,
    priceInBRL: 18990,
    enableVariants: false,
    ...overrides,
  }) as Product

const cards = (list: NonNullable<FeatureCardsData['cards']>): FeatureCardsData => ({
  blockType: 'featureCards',
  cards: list,
})

/**
 * Resolve os componentes de servidor assíncronos (os cartões leem o catálogo): o
 * React do navegador, que o RTL usa, só renderiza os síncronos.
 */
async function resolveServer(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveServer))
  if (!isValidElement(node)) return node
  const { type, props } = node as ReactElement<{ children?: ReactNode }>
  if (typeof type === 'function' && type.constructor.name === 'AsyncFunction') {
    return resolveServer(await (type as (p: unknown) => Promise<ReactNode>)(props))
  }
  if (props.children === undefined) return node
  const children = await resolveServer(props.children)
  // filhos espalhados (como no JSX): uma lista viraria aviso de `key`
  return cloneElement(node, undefined, ...(Array.isArray(children) ? children : [children]))
}

/** O catálogo cacheado com o produto 7 a `cents` (null: fora do catálogo, sem preço vendável). */
const inCatalog = (cents: number | null) =>
  catalog.get.mockResolvedValue({
    items: cents === null ? [] : [{ ...SHOWN, id: 7, slug: 'kit-firmas', cents }],
    lists: { categoria: [], linha: [], finalidade: [], material: [] },
  })

describe('featureCards: cartões de destaque', () => {
  test('sem cartões, o bloco não aparece', async () => {
    await expect(FeatureCardsBlock({ ...cards([]), isProduction: false })).resolves.toBeNull()
    await expect(
      FeatureCardsBlock({ blockType: 'featureCards', isProduction: false }),
    ).resolves.toBeNull()
    expect(catalog.get).not.toHaveBeenCalled()
  })

  test('cartão real: link e preço "a partir de" vêm do produto', async () => {
    inCatalog(18990)
    render(
      await FeatureCardsBlock({
        ...cards([
          {
            kicker: 'Kit completo',
            title: 'Kit firmas dos Orixás',
            product: product(),
            priceFromCents: 100,
            linkLabel: 'Conhecer o kit',
          },
        ]),
        isProduction: true,
      }),
    )
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/produto/kit-firmas')
    expect(within(link).getByRole('heading', { level: 2 }).textContent).toBe(
      'Kit firmas dos Orixás',
    )
    expect(link.textContent).toContain(`a partir de ${formatBRL(18990)}`)
    expect(link.textContent).toContain('Conhecer o kit')
  })

  test('produto com variações: "a partir de" é o do catálogo (todas as variações publicadas), não o das 10 do join', async () => {
    const sellable = { _status: 'published', priceInBRLEnabled: true } as const
    // a 11ª variação (a mais barata, R$ 10,90) ficou fora da página do join
    inCatalog(1090)
    render(
      await FeatureCardsBlock({
        ...cards([
          {
            title: 'Guia',
            product: product({
              enableVariants: true,
              priceInBRL: 5990,
              variants: {
                docs: Array.from({ length: 10 }, (_, i) => ({
                  id: i + 1,
                  ...sellable,
                  priceInBRL: 5000 + i * 100,
                })) as NonNullable<Product['variants']>['docs'],
                hasNextPage: true,
                totalDocs: 11,
              },
            }),
            priceFromCents: 100,
          },
        ]),
        isProduction: true,
      }),
    )
    expect(screen.getByRole('link').textContent).toContain(`a partir de ${formatBRL(1090)}`)
    expect(catalog.get).toHaveBeenCalledTimes(1)
  })

  test('produto sem preço vendável (preço desativado): sem preço, nunca o fixo do cartão (preço inventado)', async () => {
    inCatalog(null)
    render(
      await FeatureCardsBlock({
        ...cards([
          { title: 'Guia', product: product({ priceInBRLEnabled: false }), priceFromCents: 4990 },
        ]),
        isProduction: true,
      }),
    )
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/produto/kit-firmas')
    expect(link.textContent).not.toContain('a partir de')
    expect(link.textContent).not.toContain(formatBRL(4990))
  })

  test('espaço do protótipo: 40 px abaixo dos cartões', async () => {
    inCatalog(18990)
    const { container } = render(
      await FeatureCardsBlock({
        ...cards([{ title: 'Kit', product: product() }]),
        isProduction: true,
      }),
    )
    expect(container.firstElementChild!.className.split(' ')).toContain('mb-10')
  })

  test('exemplo: aparece em dev com o selo e o preço fixo, sem ler o catálogo; some em produção', async () => {
    const example = cards([
      { title: 'Drusa de ametista', priceFromCents: 7990, linkLabel: 'Ver pedra', isExample: true },
    ])
    await expect(FeatureCardsBlock({ ...example, isProduction: true })).resolves.toBeNull()
    render(await FeatureCardsBlock({ ...example, isProduction: false }))
    expect(screen.getByText('Drusa de ametista')).toBeTruthy()
    expect(document.body.textContent).toContain(`a partir de ${formatBRL(7990)}`)
    expect(screen.getByText('EXEMPLO')).toBeTruthy()
    expect(catalog.get).not.toHaveBeenCalled()
  })

  test('cartão real sem produto (apagado ou despublicado) não aparece', async () => {
    await expect(
      FeatureCardsBlock({
        ...cards([{ title: 'Sem produto', product: 99, priceFromCents: 100 }]),
        isProduction: false,
      }),
    ).resolves.toBeNull()
  })
})

describe('RenderBlocks: blocos da home', () => {
  test('o hero só mostra o botão principal quando a página tem o bloco de produtos', async () => {
    render(await RenderBlocks({ blocks: [hero()] }))
    expect(screen.queryByRole('link', { name: 'Ver destaques' })).toBeNull()
    cleanup()
    showcase.get.mockResolvedValue({ mode: 'picked', products: [SHOWN] })
    render(await RenderBlocks({ blocks: [hero(), { blockType: 'productShowcase' }] }))
    expect(screen.getByRole('link', { name: 'Ver destaques' })).toBeTruthy()
  })

  test('o nome do bloco no painel vira o id da seção (âncora)', async () => {
    render(await RenderBlocks({ blocks: [hero({ blockName: 'Destaque principal' })] }))
    expect(document.getElementById('destaque-principal')?.tagName).toBe('SECTION')
  })

  test('sem vão uniforme entre os blocos: cada um carrega o espaço do protótipo', async () => {
    inCatalog(18990)
    const { container } = render(
      await resolveServer(
        await RenderBlocks({ blocks: [hero(), cards([{ title: 'Kit', product: product() }])] }),
      ),
    )
    // sem wrapper com gap: o hero (mb-5) e os cartões (mb-10) são filhos diretos
    expect(container.querySelector('.gap-secao')).toBeNull()
    const [heroSection, cardsGrid] = Array.from(container.children)
    expect(heroSection!.tagName).toBe('SECTION')
    expect(heroSection!.className.split(' ')).toContain('mb-5')
    expect(cardsGrid!.className.split(' ')).toContain('mb-10')
  })
})

const named = (fields: Field[], name: string): Field => {
  const found = fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`campo "${name}" não existe`)
  return found
}

describe('painel', () => {
  test('a página registra os blocos do topo e a lista de seções pode ficar vazia', () => {
    const tabs = Pages.fields.find((f) => f.type === 'tabs') as { tabs: Tab[] }
    const layout = tabs.tabs
      .flatMap((t) => t.fields)
      .find((f) => 'name' in f && f.name === 'layout') as BlocksField
    expect(layout.required).not.toBe(true)
    expect(layout.blocks.map((b) => b.slug)).toEqual(
      expect.arrayContaining(['categoryIcons', 'heroOrixas', 'featureCards']),
    )
  })

  test('Orixá tem o campo "Trono"', () => {
    expect(named(Orixas.fields, 'throne')).toMatchObject({ type: 'text', label: 'Trono' })
  })

  test('a foto do slide avisa que, sem o id do Cloudinary, vale o desenho provisório', () => {
    const slides = named(HeroOrixas.fields, 'slides') as ArrayField
    const image = named(slides.fields, 'image') as UploadField
    expect(image.admin?.description).toMatch(/Cloudinary/)
  })

  test('salvar ou apagar um Orixá atualiza a home; com disableRevalidate, não', () => {
    const afterChange = Orixas.hooks?.afterChange ?? []
    const afterDelete = Orixas.hooks?.afterDelete ?? []
    // os do catálogo (catalogList: tag `catalog`, tests/int/catalog-load.int.spec.ts, e o
    // reíndice da busca, tests/int/search-index.int.spec.ts), o da vitrine (tag `home-showcase`,
    // tests/int/cache-tags.int.spec.ts) e, por último, o da home
    expect(afterChange).toHaveLength(4)
    expect(afterDelete).toHaveLength(4)
    expect(afterChange.at(-1)?.name).toBe('revalidateHome')
    expect(afterDelete.at(-1)?.name).toBe('revalidateHomeOnDelete')
    vi.mocked(revalidatePath).mockClear()
    const args = (context: Record<string, unknown>) =>
      ({
        doc: { id: 1 },
        req: { context },
      }) as unknown as Parameters<CollectionAfterChangeHook>[0] &
        Parameters<CollectionAfterDeleteHook>[0]
    const runAll = (context: Record<string, unknown>) => {
      for (const hook of afterChange) hook(args(context))
      for (const hook of afterDelete) hook(args(context))
    }
    runAll({})
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/'], ['/']])
    vi.mocked(revalidatePath).mockClear()
    runAll({ disableRevalidate: true })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  test('o seed dá a cada Orixá o Trono do protótipo (home.html L1940–2030)', () => {
    expect(seedOrixas.map(({ title, throne }) => [title, throne])).toEqual([
      ['Oxalá', 'Trono da Fé'],
      ['Logunan', 'Trono da Religião'],
      ['Ogum', 'Trono da Lei'],
      ['Oxóssi', 'Trono do Conhecimento'],
      ['Xangô', 'Trono da Justiça'],
      ['Iansã', 'Trono da Lei e do Tempo'],
      ['Oxum', 'Trono do Amor'],
      ['Oxumaré', 'Trono da Renovação'],
      ['Obá', 'Trono do Conhecimento'],
      ['Obaluaiê', 'Trono da Evolução'],
      ['Nanã', 'Trono da Decantação'],
      ['Iemanjá', 'Trono da Geração'],
    ])
  })
})

describe('blocos do topo no banco de teste', () => {
  let payload: Payload
  let orixaId: number | undefined
  let pageId: number | undefined
  const stamp = Date.now()
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  // registros próprios (título e slug únicos): apaga só o que criou
  afterAll(async () => {
    if (pageId) await payload.delete({ collection: 'pages', id: pageId, context })
    if (orixaId) await payload.delete({ collection: 'orixas', id: orixaId, context })
  })

  test('grava a home com os três blocos e lê o Orixá do slide com o Trono', async () => {
    const created = await payload.create({
      collection: 'orixas',
      data: { title: `Orixá de teste ${stamp}`, throne: 'Trono de teste' },
      context,
    })
    orixaId = created.id
    const layout: NonNullable<Page['layout']> = [
      { blockType: 'categoryIcons' },
      {
        ...hero({ slides: [{ orixa: created.id }] }),
        secondaryLink: { type: 'custom', url: '/shop', label: 'Monte seu congá' },
      },
      {
        blockType: 'featureCards',
        cards: [{ title: 'Exemplo', priceFromCents: 7990, isExample: true }],
      },
    ]
    const page = await payload.create({
      collection: 'pages',
      data: {
        title: `Home de teste ${stamp}`,
        slug: `home-teste-${stamp}`,
        hero: { type: 'none' },
        layout,
      },
      draft: false,
      context,
    })
    pageId = page.id
    const read = await payload.findByID({ collection: 'pages', id: page.id, depth: 1 })
    expect(read.layout?.map((b) => b.blockType)).toEqual([
      'categoryIcons',
      'heroOrixas',
      'featureCards',
    ])
    const slide = (read.layout?.[1] as HeroOrixasData).slides?.[0]
    expect(slide?.orixa).toMatchObject({
      title: `Orixá de teste ${stamp}`,
      throne: 'Trono de teste',
    })
    const categoryRow = read.layout?.[0] as { title?: string; viewAllLabel?: string }
    expect(categoryRow).toMatchObject({ title: 'Categorias populares', viewAllLabel: 'Ver todas' })
  })
})

describe('featureCards no banco: o produto como a home o recebe (defaultPopulate)', () => {
  let payload: Payload
  const startedAt = new Date()
  const stamp = startedAt.getTime()
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    // A montagem do banco (~30 gravações em sequência) fica aqui, no prazo dos hooks (60 s), e não
    // no prazo do teste (5 s): com a máquina ou o banco ocupados, ela passava dos 5 s e o teste
    // falhava sem nada errado (fechamento da etapa 11, 07/12/2026).
    const photo = await fakeMedia(payload, 'Foto do kit de teste')
    const product = (slug: string, data: Record<string, unknown>) =>
      payload.create({
        collection: 'products',
        data: {
          title: `Produto ${slug}`,
          slug: `${slug}-${stamp}`,
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          _status: 'published',
          ...shippingData(),
          ...data,
        },
        context,
      })
    const plain = await product('kit-simples', { priceInBRL: 2490, inventory: 3 })
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-destaque-${stamp}`, label: 'Tamanho' },
      context,
    })
    // uma opção por variação: duas variações do mesmo produto não repetem a combinação
    const options: number[] = []
    for (let i = 1; i <= 11; i++) {
      const option = await payload.create({
        collection: 'variantOptions',
        data: { variantType: type.id, label: `T${i}`, value: `t${i}` },
        context,
      })
      options.push(option.id)
    }
    const withVariants = await product('kit-variacao', {
      priceInBRL: 5990,
      inventory: 0,
      enableVariants: true,
      variantTypes: [type.id],
    })
    const variant = (option: number, priceInBRL: number) =>
      payload.create({
        collection: 'variants',
        data: {
          product: withVariants.id,
          options: [option],
          inventory: 2,
          priceInBRLEnabled: true,
          priceInBRL,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    await variant(options[0]!, 3990)
    // 11 variações: a mais barata (R$ 10,90) é a 1ª criada e fica fora das 10 que o
    // join do produto populado traz (padrão do Payload, as mais novas primeiro)
    const many = await product('kit-muitas', {
      priceInBRL: 9990,
      inventory: 0,
      enableVariants: true,
      variantTypes: [type.id],
    })
    for (let i = 0; i < 11; i++) {
      await payload.create({
        collection: 'variants',
        data: {
          product: many.id,
          options: [options[i]!],
          inventory: 1,
          priceInBRLEnabled: true,
          priceInBRL: i === 0 ? 1090 : 5000 + i * 100,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    }
    await payload.create({
      collection: 'pages',
      data: {
        title: `Destaques de teste ${stamp}`,
        slug: `destaques-teste-${stamp}`,
        hero: { type: 'none' },
        _status: 'published',
        layout: [
          {
            blockType: 'featureCards',
            cards: [
              { title: 'Kit simples', product: plain.id, priceFromCents: 100 },
              { title: 'Kit com variação', product: withVariants.id, priceFromCents: 100 },
              { title: 'Kit com muitas variações', product: many.id, priceFromCents: 100 },
            ],
          },
        ],
      },
      draft: false,
      context,
    })
  })
  // o catálogo de verdade (o unstable_cache é passagem direta nos testes); em cada
  // teste, porque o `afterEach` global zera o mock
  beforeEach(async () => {
    const actual = await vi.importActual<typeof import('@/lib/catalog/load')>('@/lib/catalog/load')
    catalog.get.mockImplementation(actual.getCatalog)
  })

  afterAll(async () => {
    await deleteDocsCreatedSince(startedAt)
  })

  test('cartão real mostra o "a partir de" do produto, com e sem variação; com 11+ variações, a mais barata fora do join conta', async () => {
    // a mesma leitura da página pública (src/app/(app)/[slug]/page.tsx, sem rascunho)
    const { docs } = await payload.find({
      collection: 'pages',
      draft: false,
      limit: 1,
      overrideAccess: false,
      pagination: false,
      where: { slug: { equals: `destaques-teste-${stamp}` } },
    })
    const block = docs[0]?.layout?.[0] as FeatureCardsData
    // a condição do bug: o produto populado traz só 10 das 11 variações, sem a mais barata
    const populated = block.cards?.[2]?.product as Product
    expect(populated.variants?.hasNextPage).toBe(true)
    const joined = (populated.variants?.docs ?? []).map((v) =>
      typeof v === 'object' ? v.priceInBRL : v,
    )
    expect(joined).toHaveLength(10)
    expect(joined).not.toContain(1090)
    render(await FeatureCardsBlock({ ...block, isProduction: true }))
    const [simple, varied, crowded] = screen.getAllByRole('link')
    expect(simple!.textContent).toContain(`a partir de ${formatBRL(2490)}`)
    expect(varied!.textContent).toContain(`a partir de ${formatBRL(3990)}`)
    expect(crowded!.textContent).toContain(`a partir de ${formatBRL(1090)}`)
  })
})
