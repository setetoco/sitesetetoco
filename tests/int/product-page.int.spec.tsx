import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { cleanup, render, screen, within } from '@testing-library/react'
import type React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import ProductPage, { generateMetadata } from '@/app/(app)/produto/[slug]/page'
import { brand } from '@/lib/brand'
import type { PageVariant, ProductPageData, VariantGroup } from '@/lib/product/types'
import { generateTitle } from '@/plugins'
import { getServerSideURL } from '@/utilities/getURL'

/**
 * Etapa 8, tarefa 7: a rota `/produto/[slug]`: lê o produto uma vez por pedido
 * (público do cache; modo rascunho, só para administrador logado, direto do
 * banco — tarefa 14b), 404, o antigo
 * `?variant=<id>` → 308 para `?variacao=`, metadados (título, descrição,
 * canonical sem `?variacao`, Open Graph, `noindex` no rascunho), caminho
 * "Você está aqui" e o JSON-LD `Product`.
 */

// O RichText traz os blocos do template; o de código importa o @payloadcms/ui (CSS que o Node não lê).

const db = vi.hoisted(() => ({
  cached: vi.fn(),
  load: vi.fn(),
  /** O cookie do modo rascunho do Next (o mesmo para todo mundo num build). */
  draft: false,
  /** Quem está logado agora (`payload.auth`): só administrador vê rascunho. */
  user: null as null | { roles: ('admin' | 'customer')[] },
  /** O que `getPayload` entrega: o leitor do rascunho recebe este mesmo objeto. */
  payload: { marker: 'payload de teste', auth: vi.fn(), logger: { error: vi.fn() } },
}))
const ADMIN = { roles: ['admin' as const] }
vi.mock('@/lib/product/load', () => ({ getProductPage: db.cached, loadProductPage: db.load }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => db.payload,
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: db.draft }),
  headers: async () => new Headers(),
}))
const nav = vi.hoisted(() => ({
  permanentRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock('next/navigation', () => ({
  permanentRedirect: nav.permanentRedirect,
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  // A compra (`ProductView`) lê o endereço e põe no carrinho: aqui vale a escolha da página.
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ addItem: vi.fn() }),
}))
/** Props que a página entrega à compra (componente do navegador): o componente real, espiado. */
const view = vi.hoisted(() => ({ data: [] as Record<string, unknown>[] }))
vi.mock('@/components/product/ProductView.client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/product/ProductView.client')>()
  return {
    ProductView: (props: React.ComponentProps<typeof actual.ProductView>) => {
      view.data.push(props.data)
      return <actual.ProductView {...props} />
    },
  }
})
/** Como em catalog-page: o `cache` do React guarda por argumentos, e cada teste começa limpo. */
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

const COR: VariantGroup = {
  typeId: 1,
  label: 'Cor',
  options: [
    { id: 10, label: 'Verde Musgo', slug: 'verde-musgo' },
    { id: 11, label: 'Azul', slug: 'azul' },
  ],
}

const variant = (id: number, overrides: Partial<PageVariant> = {}): PageVariant => ({
  id,
  optionIds: [10],
  cents: 2490,
  inventory: 3,
  sku: null,
  weightGrams: null,
  dimensionsCm: null,
  ...overrides,
})

/** Rich text com parágrafos: o texto que a descrição do Google pode usar. */
const richText = (...paragraphs: string[]): SerializedEditorState =>
  ({
    root: {
      type: 'root',
      version: 1,
      direction: 'ltr',
      format: '',
      indent: 0,
      children: paragraphs.map((text) => ({
        type: 'paragraph',
        version: 1,
        direction: 'ltr',
        format: '',
        indent: 0,
        textFormat: 0,
        children: [
          { type: 'text', version: 1, text, format: 0, detail: 0, mode: 'normal', style: '' },
        ],
      })),
    },
  }) as unknown as SerializedEditorState

const product = (overrides: Partial<ProductPageData> = {}): ProductPageData => ({
  id: 1,
  slug: 'vela-7-dias',
  title: 'Vela de 7 dias',
  isDraft: false,
  cents: 2490,
  hasVariants: true,
  inventory: 0,
  sku: null,
  groups: [COR],
  variants: [
    variant(7, { optionIds: [10], cents: 2490 }),
    variant(8, { optionIds: [11], cents: 3190 }),
  ],
  gallery: [
    { image: { publicId: 'test/vela-frente', alt: 'Vela verde de frente' }, optionId: null },
    { image: { publicId: 'test/vela-lado', alt: 'Vela de lado' }, optionId: null },
  ],
  category: { title: 'Velas', slug: 'velas', icon: 'candle' },
  materials: [],
  weightGrams: null,
  dimensionsCm: null,
  origin: null,
  safetyNotice: null,
  description: richText('Vela de parafina para sete dias.', 'Queima por até 168 horas.'),
  usageCare: null,
  meta: { title: null, description: null, image: null },
  ...overrides,
})

const args = (slug: string, search: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve({ slug }),
  searchParams: Promise.resolve(search),
})

/** Abre a página e devolve o JSON-LD `Product` impresso nela. */
async function productJsonLd(slug = 'vela-7-dias') {
  const { container } = render(await ProductPage(args(slug)))
  const scripts = [...container.querySelectorAll('script[type="application/ld+json"]')]
  const ld = scripts.map((script) => JSON.parse(script.textContent ?? '{}'))
  return { ld: ld.find((item) => item['@type'] === 'Product'), raw: scripts }
}

beforeEach(() => {
  db.draft = false
  db.user = null
  db.payload.auth.mockImplementation(async () => ({ permissions: {}, user: db.user }))
  db.cached.mockResolvedValue(product())
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'nuvem-teste'
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  memo.reset()
})

describe('leitura', () => {
  test('fora do rascunho lê do cache público (getProductPage), uma vez por pedido', async () => {
    await generateMetadata(args('vela-7-dias'))
    render(await ProductPage(args('vela-7-dias')))
    expect(db.cached).toHaveBeenCalledTimes(1)
    expect(db.cached).toHaveBeenCalledWith('vela-7-dias')
    expect(db.load).not.toHaveBeenCalled()
  })

  test('modo rascunho com administrador logado: a última versão direto do banco (loadProductPage, draft: true)', async () => {
    db.draft = true
    db.user = ADMIN
    db.load.mockResolvedValue(product({ isDraft: true }))
    render(await ProductPage(args('vela-7-dias')))
    expect(db.load).toHaveBeenCalledWith(db.payload, 'vela-7-dias', { draft: true })
    expect(db.cached).not.toHaveBeenCalled()
  })

  test.each([
    ['ninguém logado', null],
    ['cliente logado', { roles: ['customer' as const] }],
  ])(
    'cookie do rascunho com %s: o caminho público (cache), nunca o rascunho, e sem noindex',
    async (_who, user) => {
      db.draft = true
      db.user = user
      db.load.mockResolvedValue(product({ isDraft: true }))
      render(await ProductPage(args('vela-7-dias')))
      const metadata = await generateMetadata(args('vela-7-dias'))
      expect(db.cached).toHaveBeenCalledWith('vela-7-dias')
      expect(db.load).not.toHaveBeenCalled()
      expect(metadata.robots).toBeUndefined()
    },
  )

  test('produto que não existe (ou não pode aparecer) → 404; a aba diz "Página não encontrada"', async () => {
    db.cached.mockResolvedValue(null)
    await expect(ProductPage(args('nao-existe'))).rejects.toThrow('NEXT_NOT_FOUND')
    expect(await generateMetadata(args('nao-existe'))).toEqual({ title: 'Página não encontrada' })
  })
})

describe('?variant=<id> (endereço antigo do exemplo)', () => {
  test('id de variação do produto → 308 para ?variacao=<valor>', async () => {
    await expect(ProductPage(args('vela-7-dias', { variant: '7' }))).rejects.toThrow(
      /^NEXT_REDIRECT \/produto\/vela-7-dias\?variacao=verde-musgo$/,
    )
    expect(nav.permanentRedirect).toHaveBeenCalledTimes(1)
  })

  test.each([['999'], ['abc'], [['7', '8']]])(
    'id %j desconhecido ou inválido → sem redirecionar, página na escolha padrão',
    async (raw) => {
      render(await ProductPage(args('vela-7-dias', { variant: raw })))
      expect(nav.permanentRedirect).not.toHaveBeenCalled()
      expect(screen.getByRole('heading', { level: 1, name: 'Vela de 7 dias' })).toBeTruthy()
    },
  )
})

describe('página', () => {
  test('h1 com o nome e o preço da variação padrão (a mais barata com estoque)', async () => {
    db.cached.mockResolvedValue(
      product({
        variants: [
          variant(7, { optionIds: [10], cents: 1990, inventory: 0 }),
          variant(8, { optionIds: [11], cents: 3190 }),
          variant(9, { optionIds: [12], cents: 2990, inventory: 0 }),
        ],
        groups: [
          { ...COR, options: [...COR.options, { id: 12, label: 'Branca', slug: 'branca' }] },
        ],
        cents: 1990,
      }),
    )
    render(await ProductPage(args('vela-7-dias')))
    expect(screen.getByRole('heading', { level: 1, name: 'Vela de 7 dias' })).toBeTruthy()
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
  })

  test('?variacao escolhe a variação mostrada', async () => {
    render(await ProductPage(args('vela-7-dias', { variacao: 'azul' })))
    expect(screen.getByText('R$ 31,90')).toBeTruthy()
  })

  test('sem variação: o preço do produto', async () => {
    db.cached.mockResolvedValue(
      product({ hasVariants: false, groups: [], variants: [], cents: 4500, inventory: 2 }),
    )
    render(await ProductPage(args('vela-7-dias')))
    expect(screen.getByText('R$ 45,00')).toBeTruthy()
  })

  test('rascunho sem preço vendável: a página abre, sem preço', async () => {
    db.draft = true
    db.user = ADMIN
    db.load.mockResolvedValue(
      product({ isDraft: true, cents: 0, hasVariants: false, groups: [], variants: [] }),
    )
    render(await ProductPage(args('vela-7-dias')))
    expect(screen.getByRole('heading', { level: 1, name: 'Vela de 7 dias' })).toBeTruthy()
    expect(screen.queryByText(/R\$/)).toBeNull()
  })

  test('caminho: Início › categoria › produto (atual, sem link)', async () => {
    render(await ProductPage(args('vela-7-dias')))
    const nav = screen.getByRole('navigation', { name: 'Você está aqui' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Início', '/'],
      ['Velas', '/categoria/velas'],
    ])
    expect(within(nav).getByText('Vela de 7 dias').getAttribute('aria-current')).toBe('page')
  })

  test('ao navegador vai só o que a compra mostra: sem descrição, uso e cuidados nem SEO', async () => {
    db.cached.mockResolvedValue(product({ usageCare: richText('Acenda num suporte firme.') }))
    view.data.length = 0
    render(await ProductPage(args('vela-7-dias')))
    const keys = Object.keys(view.data.at(-1) ?? {})
    expect(keys).toContain('variants')
    expect(keys).not.toContain('description')
    expect(keys).not.toContain('usageCare')
    expect(keys).not.toContain('meta')
  })

  test('"Sobre este produto" e "Uso e cuidados" saem do servidor, depois da compra', async () => {
    db.cached.mockResolvedValue(product({ usageCare: richText('Acenda num suporte firme.') }))
    render(await ProductPage(args('vela-7-dias')))
    const buy = screen.getByRole('region', { name: 'Informações de compra' })
    const about = screen.getByRole('region', { name: 'Sobre este produto' })
    const usage = screen.getByRole('region', { name: 'Uso e cuidados' })
    expect(within(about).getByText('Vela de parafina para sete dias.')).toBeTruthy()
    expect(within(usage).getByText('Acenda num suporte firme.')).toBeTruthy()
    expect(buy.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(about.compareDocumentPosition(usage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('ficha do produto na compra, montada do cadastro', async () => {
    db.cached.mockResolvedValue(product({ origin: 'Brasil', weightGrams: 700 }))
    render(await ProductPage(args('vela-7-dias')))
    const buy = screen.getByRole('region', { name: 'Informações de compra' })
    expect(within(buy).getByRole('heading', { level: 2, name: 'Ficha do produto' })).toBeTruthy()
    expect(within(buy).getByText('Origem').nextElementSibling?.textContent).toBe('Brasil')
  })

  test('sem categoria: Início › produto', async () => {
    db.cached.mockResolvedValue(product({ category: null }))
    render(await ProductPage(args('vela-7-dias')))
    const nav = screen.getByRole('navigation', { name: 'Você está aqui' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Início'])
    expect(within(nav).getByText('Vela de 7 dias').getAttribute('aria-current')).toBe('page')
  })
})

describe('JSON-LD Product', () => {
  test('Offer com o "a partir de" em reais ("24.90"), BRL, em estoque e o endereço canônico', async () => {
    const { ld } = await productJsonLd()
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Vela de 7 dias',
      description: 'Vela de parafina para sete dias. Queima por até 168 horas.',
      offers: {
        '@type': 'Offer',
        price: '24.90',
        priceCurrency: 'BRL',
        availability: 'https://schema.org/InStock',
        url: new URL('/produto/vela-7-dias', getServerSideURL()).toString(),
      },
    })
  })

  test('nenhuma variação com estoque → OutOfStock', async () => {
    db.cached.mockResolvedValue(
      product({
        variants: [variant(7, { inventory: 0 }), variant(8, { optionIds: [11], inventory: 0 })],
      }),
    )
    const { ld } = await productJsonLd()
    expect(ld.offers.availability).toBe('https://schema.org/OutOfStock')
  })

  test.each([
    [2, 'https://schema.org/InStock'],
    [0, 'https://schema.org/OutOfStock'],
  ])('sem variação, estoque %i → %s', async (inventory, availability) => {
    db.cached.mockResolvedValue(
      product({ hasVariants: false, groups: [], variants: [], inventory }),
    )
    const { ld } = await productJsonLd()
    expect(ld.offers.availability).toBe(availability)
  })

  test('nome com "</script>" não fecha a tag', async () => {
    db.cached.mockResolvedValue(product({ title: 'Vela </script><b>x' }))
    const { raw, ld } = await productJsonLd()
    expect(raw.every((script) => !script.innerHTML.includes('</script>'))).toBe(true)
    expect(ld.name).toBe('Vela </script><b>x')
  })
})

describe('metadados', () => {
  test('título do SEO sem o nome da loja (como o seed grava): a aba ganha "| <loja>", como as outras páginas', async () => {
    db.cached.mockResolvedValue(
      product({ meta: { title: 'Vela verde de 7 dias', description: null, image: null } }),
    )
    const metadata = await generateMetadata(args('vela-7-dias'))
    expect(metadata.title).toEqual({ absolute: `Vela verde de 7 dias | ${brand.name}` })
  })

  test('sem SEO preenchido: "<nome> | <loja>", começo da descrição, canonical e a 1ª foto', async () => {
    const metadata = await generateMetadata(args('vela-7-dias', { variacao: 'azul' }))
    expect(metadata.title).toEqual({ absolute: `Vela de 7 dias | ${brand.name}` })
    expect(metadata.description).toBe('Vela de parafina para sete dias. Queima por até 168 horas.')
    // Canonical sem ?variacao: uma página por produto no Google.
    expect(metadata.alternates?.canonical).toBe('/produto/vela-7-dias')
    expect(metadata.openGraph?.images).toEqual([
      {
        url: 'https://res.cloudinary.com/nuvem-teste/image/upload/b_auto,c_pad,w_1200,h_630/f_jpg/q_auto/v1/test/vela-frente',
        width: 1200,
        height: 630,
        alt: 'Vela verde de frente',
      },
    ])
    expect(metadata.robots).toBeUndefined()
  })

  test('com SEO preenchido no painel: título, descrição e imagem do SEO', async () => {
    db.cached.mockResolvedValue(
      product({
        meta: {
          title: `Vela verde de 7 dias | ${brand.name}`,
          description: 'A vela de sete dias.',
          image: {
            url: 'https://res.cloudinary.com/x/seo.jpg',
            width: 800,
            height: 600,
            alt: 'SEO',
          },
        },
      }),
    )
    const metadata = await generateMetadata(args('vela-7-dias'))
    expect(metadata.title).toEqual({ absolute: `Vela verde de 7 dias | ${brand.name}` })
    expect(metadata.description).toBe('A vela de sete dias.')
    expect(metadata.openGraph?.images).toEqual([
      { url: 'https://res.cloudinary.com/x/seo.jpg', width: 800, height: 600, alt: 'SEO' },
    ])
  })

  test('descrição longa: até 160 caracteres, cortada entre palavras', async () => {
    const long = Array.from({ length: 40 }, (_, i) => `palavra${i}`).join(' ')
    db.cached.mockResolvedValue(product({ description: richText(long) }))
    const { description } = await generateMetadata(args('vela-7-dias'))
    expect(description!.length).toBeLessThanOrEqual(160)
    expect(description!.endsWith('…')).toBe(true)
    expect(long.startsWith(description!.slice(0, -1))).toBe(true)
    expect(long[description!.length - 1]).toBe(' ')
  })

  test('sem descrição nem foto: sem descrição própria e sem imagem', async () => {
    db.cached.mockResolvedValue(product({ description: null, gallery: [] }))
    const metadata = await generateMetadata(args('vela-7-dias'))
    expect(metadata.description).toBeUndefined()
    expect(metadata.openGraph?.images).toBeUndefined()
  })

  test('rascunho (pré-visualização do painel): noindex', async () => {
    db.draft = true
    db.user = ADMIN
    db.load.mockResolvedValue(product({ isDraft: true }))
    const metadata = await generateMetadata(args('vela-7-dias'))
    expect(metadata.robots).toMatchObject({ index: false })
  })
})

describe('generateTitle do plugin de SEO', () => {
  test('"<nome> | <loja>"; sem nome, só a loja', () => {
    expect(generateTitle({ doc: { title: 'Vela de 7 dias' } } as never)).toBe(
      `Vela de 7 dias | ${brand.name}`,
    )
    expect(generateTitle({ doc: {} } as never)).toBe(brand.name)
  })
})
