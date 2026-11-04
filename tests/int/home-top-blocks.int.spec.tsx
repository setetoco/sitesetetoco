import { act, cleanup, render, screen, within } from '@testing-library/react'
import { revalidatePath } from 'next/cache'
import type {
  BlocksField,
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  Field,
  Payload,
  Tab,
} from 'payload'
import { getPayload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { CategoryIconsBlock } from '@/blocks/home/CategoryIcons/Component'
import { FeatureCardsBlock } from '@/blocks/home/FeatureCards/Component'
import { HeroOrixasBlock, heroPrimaryLabel } from '@/blocks/home/HeroOrixas/Component'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Orixas } from '@/collections/Orixas'
import { Pages } from '@/collections/Pages'
import { orixas as seedOrixas } from '@/endpoints/seed'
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
import type { NavCategory } from '@/utilities/getCategories'

/**
 * Etapa 6, tarefa 9: os três blocos do topo da home (docs/prototypes/home.html
 * L1860–2066): fileira de categorias, hero com o carrossel dos Orixás e os
 * cartões de destaque. Bloco sem dados não aparece; exemplo nunca em produção.
 */

const categories = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/utilities/getCategories', () => ({ getCategories: () => categories.get() }))
// RenderBlocks traz os blocos do template; o de código importa o @payloadcms/ui (CSS que o Node não lê).
vi.mock('@/blocks/Code/CopyButton', () => ({ CopyButton: () => null }))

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
})

const CATEGORIES: NavCategory[] = [
  { id: 3, title: 'Firmas', slug: 'firmas', icon: 'goblet', href: '/shop?category=3' },
  { id: 4, title: 'Velas', slug: 'velas', icon: 'candle', href: '/shop?category=4' },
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
    expect(within(section).getByRole('heading', { level: 2 }).textContent).toBe(
      'Categorias populares',
    )
    expect(within(section).getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe(
      '/shop',
    )
    const list = within(section).getByRole('list')
    const links = within(list).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Firmas', '/shop?category=3'],
      ['Velas', '/shop?category=4'],
    ])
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
  primaryLink: { type: 'custom', url: '#mais-vendidos' },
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
    priceInBRL: 18990,
    enableVariants: false,
    ...overrides,
  }) as Product

const cards = (list: NonNullable<FeatureCardsData['cards']>): FeatureCardsData => ({
  blockType: 'featureCards',
  cards: list,
})

describe('featureCards: cartões de destaque', () => {
  test('sem cartões, o bloco não aparece', () => {
    expect(FeatureCardsBlock({ ...cards([]), isProduction: false })).toBeNull()
    expect(FeatureCardsBlock({ blockType: 'featureCards', isProduction: false })).toBeNull()
  })

  test('cartão real: link e preço "a partir de" vêm do produto', () => {
    render(
      FeatureCardsBlock({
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
    expect(link.getAttribute('href')).toBe('/products/kit-firmas')
    expect(within(link).getByRole('heading', { level: 2 }).textContent).toBe(
      'Kit firmas dos Orixás',
    )
    expect(link.textContent).toContain(`a partir de ${formatBRL(18990)}`)
    expect(link.textContent).toContain('Conhecer o kit')
  })

  test('produto com variações: "a partir de" é a variação mais barata', () => {
    render(
      FeatureCardsBlock({
        ...cards([
          {
            title: 'Guia',
            product: product({
              enableVariants: true,
              priceInBRL: null,
              variants: {
                docs: [
                  { id: 1, priceInBRL: 5990 },
                  { id: 2, priceInBRL: 4990 },
                ] as NonNullable<Product['variants']>['docs'],
              },
            }),
          },
        ]),
        isProduction: true,
      }),
    )
    expect(screen.getByRole('link').textContent).toContain(`a partir de ${formatBRL(4990)}`)
  })

  test('exemplo: aparece em dev com o selo e o preço fixo; some em produção', () => {
    const example = cards([
      { title: 'Drusa de ametista', priceFromCents: 7990, linkLabel: 'Ver pedra', isExample: true },
    ])
    expect(FeatureCardsBlock({ ...example, isProduction: true })).toBeNull()
    render(FeatureCardsBlock({ ...example, isProduction: false }))
    expect(screen.getByText('Drusa de ametista')).toBeTruthy()
    expect(document.body.textContent).toContain(`a partir de ${formatBRL(7990)}`)
    expect(screen.getByText('EXEMPLO')).toBeTruthy()
  })

  test('cartão real sem produto (apagado ou despublicado) não aparece', () => {
    expect(
      FeatureCardsBlock({
        ...cards([{ title: 'Sem produto', product: 99, priceFromCents: 100 }]),
        isProduction: false,
      }),
    ).toBeNull()
  })
})

describe('RenderBlocks: blocos da home', () => {
  test('o hero só mostra o botão principal quando a página tem o bloco de produtos', () => {
    render(<RenderBlocks blocks={[hero()]} />)
    expect(screen.queryByRole('link', { name: 'Ver destaques' })).toBeNull()
    cleanup()
    render(<RenderBlocks blocks={[hero(), { blockType: 'productShowcase' } as never]} />)
    expect(screen.getByRole('link', { name: 'Ver destaques' })).toBeTruthy()
  })

  test('o nome do bloco no painel vira o id da seção (âncora)', () => {
    render(<RenderBlocks blocks={[hero({ blockName: 'Destaque principal' })]} />)
    expect(document.getElementById('destaque-principal')?.tagName).toBe('SECTION')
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

  test('salvar ou apagar um Orixá atualiza a home; com disableRevalidate, não', () => {
    const afterChange = Orixas.hooks?.afterChange ?? []
    const afterDelete = Orixas.hooks?.afterDelete ?? []
    expect(afterChange).toHaveLength(1)
    expect(afterDelete).toHaveLength(1)
    vi.mocked(revalidatePath).mockClear()
    const args = (context: Record<string, unknown>) =>
      ({
        doc: { id: 1 },
        req: { context },
      }) as unknown as Parameters<CollectionAfterChangeHook>[0] &
        Parameters<CollectionAfterDeleteHook>[0]
    afterChange[0]!(args({}))
    afterDelete[0]!(args({}))
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/'], ['/']])
    vi.mocked(revalidatePath).mockClear()
    afterChange[0]!(args({ disableRevalidate: true }))
    afterDelete[0]!(args({ disableRevalidate: true }))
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
        primaryLink: { type: 'custom', url: '#mais-vendidos' },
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
