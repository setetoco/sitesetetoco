import { cleanup, render, screen } from '@testing-library/react'
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import PageTemplate, { generateMetadata } from '@/app/(app)/[slug]/page'
import { brand } from '@/lib/brand'
import type { Page } from '@/payload-types'

/**
 * Etapa 6, tarefa 12: a página `home` monta os blocos do painel. Sem o hero do
 * template e sem o conteúdo estático do exemplo do Payload: sem home publicada,
 * um estado vazio com saída para a loja; com todos os blocos vazios, nada de
 * seção vazia nem erro (sobram só o cabeçalho e o rodapé do layout).
 */

const db = vi.hoisted(() => ({
  pages: [] as unknown[],
  find: vi.fn(),
  /** O cookie do modo rascunho do Next (o mesmo para todo mundo num build). */
  draft: false,
  /** Quem está logado agora (`payload.auth`): só administrador vê rascunho (tarefa 14b). */
  user: null as null | { roles: ('admin' | 'customer')[] },
  auth: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ find: db.find, auth: db.auth, logger: { error: vi.fn() } }),
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: db.draft }),
  headers: async () => new Headers(),
}))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
// blocos que buscam dados: sem categoria e sem produto
vi.mock('@/lib/catalog/getCategories', () => ({ getCategories: async () => [] }))
vi.mock('@/lib/showcase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/showcase')>()),
  getShowcase: async () => ({ mode: 'picked', products: [] }),
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => ({}) }))

/** O jsdom não tem os observers que o carrossel do hero usa ao montar, nem `matchMedia`. */
class FakeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  window.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
  window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  db.pages = []
  db.draft = false
  db.user = null
  db.auth.mockImplementation(async () => ({ permissions: {}, user: db.user }))
  db.find.mockImplementation(
    async ({ where }: { where: { and: { slug?: { equals: string } }[] } }) => {
      const slug = where.and.find((w) => w.slug)?.slug?.equals
      return { docs: db.pages.filter((p) => (p as Page).slug === slug) }
    },
  )
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

/**
 * Resolve os componentes de servidor assíncronos (`RenderBlocks`, a fileira de
 * categorias): o React do navegador, que o RTL usa, só renderiza os síncronos.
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

const renderPage = async (slug?: string) =>
  render(await resolveServer(await PageTemplate(params(slug))))

const params = (slug?: string) => ({ params: Promise.resolve(slug ? { slug } : {}) })

/** Os 10 blocos da home sem nenhum dado. */
const EMPTY_LAYOUT = [
  { blockType: 'categoryIcons' },
  { blockType: 'heroOrixas', title: '', slides: [] },
  { blockType: 'featureCards', cards: [] },
  { blockType: 'productShowcase', exampleCards: [] },
  { blockType: 'purposeCards', title: '', cards: [] },
  { blockType: 'editorialStory', title: '' },
  { blockType: 'weeklyOffers', title: '', cards: [] },
  { blockType: 'socialProof', title: '', stats: [], testimonials: [] },
  { blockType: 'blogTeaser', title: '', posts: [] },
  { blockType: 'newsletter', title: '', buttonLabel: '', successMessage: '' },
] as unknown as NonNullable<Page['layout']>

const home = (over: Partial<Page> = {}): Page =>
  ({
    id: 1,
    slug: 'home',
    title: 'Página inicial',
    _status: 'published',
    hero: { type: 'none' },
    layout: EMPTY_LAYOUT,
    meta: { title: 'Artigos de Umbanda online', description: 'Firmas, guias e velas.' },
    ...over,
  }) as Page

/** Hero preenchido: slide com o Orixá populado (como o `depth` da página devolve). */
const HERO = {
  blockType: 'heroOrixas',
  title: 'Tudo para o seu axé',
  slides: [{ orixa: { id: 4, title: 'Oxóssi', throne: 'Trono do Conhecimento' } }],
}

describe('home', () => {
  test('com todos os blocos vazios, renderiza sem erro e sem nenhuma seção: só o h1 oculto', async () => {
    const errors = vi.spyOn(console, 'error')
    db.pages = [home()]
    const { container } = await renderPage()
    expect(container.querySelector('section')).toBeNull()
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    // sem o hero (que leva o h1 da página), o nome da loja fica como h1 só para o leitor de tela
    const headings = screen.getAllByRole('heading')
    expect(headings).toHaveLength(1)
    expect(headings[0]!.tagName).toBe('H1')
    expect(headings[0]!.className.split(' ')).toContain('sr-only')
    expect(container.textContent).toBe(brand.name)
    expect(errors).not.toHaveBeenCalled()
  })

  test('sem o bloco do hero no painel, o h1 oculto com o nome da loja', async () => {
    db.pages = [home({ layout: EMPTY_LAYOUT.filter((b) => b.blockType !== 'heroOrixas') })]
    await renderPage()
    expect(screen.getByRole('heading', { level: 1, name: brand.name })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  test('com o hero preenchido, o h1 é o do hero: um só, sem o oculto', async () => {
    db.pages = [home({ layout: [HERO, ...EMPTY_LAYOUT.slice(2)] as typeof EMPTY_LAYOUT })]
    await renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Tudo para o seu axé' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: brand.name })).toBeNull()
  })

  test('sem o hero do template, mesmo que o painel tenha um', async () => {
    db.pages = [
      home({
        hero: {
          type: 'lowImpact',
          richText: {
            root: {
              type: 'root',
              children: [
                {
                  type: 'paragraph',
                  version: 1,
                  children: [{ type: 'text', text: 'Hero do template', version: 1 }],
                },
              ],
              direction: 'ltr',
              format: '',
              indent: 0,
              version: 1,
            },
          },
        },
      }),
    ]
    await renderPage()
    expect(screen.queryByText('Hero do template')).toBeNull()
  })

  test('sem home publicada: "Loja em preparação" com o caminho para a loja', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Loja em preparação' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver produtos' }).getAttribute('href')).toBe('/shop')
  })

  test('outra página que não existe continua sendo 404', async () => {
    await expect(PageTemplate(params('nao-existe'))).rejects.toThrow('NEXT_NOT_FOUND')
  })
})

describe('rascunho (tarefa 14b)', () => {
  const PUBLISHED_ONLY = { _status: { equals: 'published' } }
  type PageRead = { collection: string; draft: boolean; where: { and: unknown[] } }
  /** As leituras da coleção `pages` (os blocos da home leem outras coleções). */
  const pageReads = (): PageRead[] =>
    db.find.mock.calls
      .map(([options]) => options as PageRead)
      .filter((options) => options.collection === 'pages')

  test.each([
    ['ninguém logado', null],
    ['cliente logado', { roles: ['customer' as const] }],
  ])('cookie do rascunho com %s: só página publicada, como o público', async (_who, user) => {
    db.draft = true
    db.user = user
    db.pages = [home()]
    await renderPage()
    const reads = pageReads()
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatchObject({
      draft: false,
      overrideAccess: false,
      where: { and: expect.arrayContaining([PUBLISHED_ONLY]) },
    })
  })

  test('cookie do rascunho com administrador logado: a última versão, inclusive rascunho', async () => {
    db.draft = true
    db.user = { roles: ['admin'] }
    db.pages = [home({ _status: 'draft' })]
    await renderPage()
    const reads = pageReads()
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatchObject({ draft: true, overrideAccess: true })
    expect(reads[0]!.where.and).not.toContainEqual(PUBLISHED_ONLY)
  })
})

describe('home: SEO', () => {
  test('título e descrição vêm do painel', async () => {
    db.pages = [home()]
    const meta = await generateMetadata(params())
    expect(meta.title).toEqual({ absolute: 'Artigos de Umbanda online' })
    expect(meta.description).toBe('Firmas, guias e velas.')
  })

  test('sem home publicada, nada do exemplo do Payload: vale o título padrão do layout', async () => {
    const meta = await generateMetadata(params())
    expect(meta.title).toBeUndefined()
    expect(JSON.stringify(meta)).not.toMatch(/payload/i)
  })
})

describe('endereço sem página (404 da loja)', () => {
  test('a aba diz "Página não encontrada" (o layout completa "| Loja 7 Toco"), não só o nome da loja', async () => {
    const meta = await generateMetadata(params('nao-existe'))
    expect(meta.title).toBe('Página não encontrada')
  })
})

describe('página do painel fora da home', () => {
  test('sem hero: o título da página é o h1', async () => {
    db.pages = [home({ id: 2, slug: 'contato', title: 'Contato', layout: [] })]
    await renderPage('contato')
    expect(screen.getByRole('heading', { level: 1, name: 'Contato' })).toBeTruthy()
  })
})
