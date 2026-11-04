import { cleanup, render, screen } from '@testing-library/react'
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import PageTemplate, { generateMetadata } from '@/app/(app)/[slug]/page'
import type { Page } from '@/payload-types'

/**
 * Etapa 6, tarefa 12: a página `home` monta os blocos do painel. Sem o hero do
 * template e sem o conteúdo estático do exemplo do Payload: sem home publicada,
 * um estado vazio com saída para a loja; com todos os blocos vazios, nada de
 * seção vazia nem erro (sobram só o cabeçalho e o rodapé do layout).
 */

const db = vi.hoisted(() => ({ pages: [] as unknown[], find: vi.fn() }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({ find: db.find }),
}))
vi.mock('next/headers', () => ({ draftMode: async () => ({ isEnabled: false }) }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
// blocos que buscam dados: sem categoria e sem produto
vi.mock('@/utilities/getCategories', () => ({ getCategories: async () => [] }))
vi.mock('@/lib/showcase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/showcase')>()),
  getShowcase: async () => ({ mode: 'picked', products: [] }),
}))
// RenderBlocks traz os blocos do template; o de código importa o @payloadcms/ui (CSS que o Node não lê).
vi.mock('@/blocks/Code/CopyButton', () => ({ CopyButton: () => null }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => ({}) }))

beforeEach(() => {
  db.pages = []
  db.find.mockImplementation(
    async ({ where }: { where: { and: { slug?: { equals: string } }[] } }) => {
      const slug = where.and.find((w) => w.slug)?.slug?.equals
      return { docs: db.pages.filter((p) => (p as Page).slug === slug) }
    },
  )
})

afterEach(() => {
  cleanup()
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

describe('home', () => {
  test('com todos os blocos vazios, renderiza sem erro e sem nenhuma seção', async () => {
    const errors = vi.spyOn(console, 'error')
    db.pages = [home()]
    const { container } = await renderPage()
    expect(container.querySelector('section')).toBeNull()
    expect(screen.queryAllByRole('heading')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(container.textContent).toBe('')
    expect(errors).not.toHaveBeenCalled()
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

describe('home: SEO', () => {
  test('título e descrição vêm do painel', async () => {
    db.pages = [home()]
    const meta = await generateMetadata(params())
    expect(meta.title).toBe('Artigos de Umbanda online')
    expect(meta.description).toBe('Firmas, guias e velas.')
  })

  test('sem home publicada, nada do exemplo do Payload: vale o título padrão do layout', async () => {
    const meta = await generateMetadata(params())
    expect(meta.title).toBeUndefined()
    expect(JSON.stringify(meta)).not.toMatch(/payload/i)
  })
})
