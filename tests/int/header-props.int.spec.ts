import type { ReactElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Header } from '@/components/Header'
import { toClientHeader } from '@/components/Header/clientHeader'
import type { HeaderClient } from '@/components/Header/index.client'
import { headerData } from '@/endpoints/seed/home'
import { CATEGORIES } from '@/lib/categories'
import type { Category, Header as HeaderDoc, Page } from '@/payload-types'

import { findLeftovers } from '../../scripts/launch/leftovers'

/**
 * Fechamento da etapa 6: o exemplo nunca vai para produção, nem nos dados que
 * o servidor manda ao componente de cliente (o RSC payload vai inteiro em toda
 * página). O `Header` do servidor filtra e entrega só o que é desenhado: links
 * já como endereço e texto, sem os documentos de página e de categoria.
 */

const data = vi.hoisted(() => ({ header: null as unknown }))
vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: () => async () => data.header,
}))
vi.mock('@/utilities/getCategories', () => ({
  getCategories: async () => [
    { id: 1, title: 'Firmas', slug: 'firmas', icon: 'goblet', href: '/categoria/firmas' },
  ],
}))
vi.mock('@/components/Header/index.client', () => ({ HeaderClient: () => null }))

type ClientProps = Parameters<typeof HeaderClient>[0]

const PAGE_BODY = 'Texto inteiro da página Sobre, que o menu não desenha'
const aboutPage = {
  id: 9,
  title: 'Sobre a loja',
  slug: 'sobre',
  hero: { type: 'none' },
  layout: [{ blockType: 'content', columns: [{ richText: PAGE_BODY }] }],
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
} as unknown as Page

const firmas = {
  id: 1,
  title: 'Firmas',
  slug: 'firmas',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
} as Category

/** O cabeçalho do seed (todo exemplo) + um aviso e um submenu reais, como o `depth: 1` devolve. */
function seededHeader(): HeaderDoc {
  const categoryIds = Object.fromEntries(CATEGORIES.map((title, i) => [title, i + 1])) as Record<
    (typeof CATEGORIES)[number],
    number
  >
  const seed = headerData({ categoryIds, lists: { linha: [], finalidade: [], material: [] } })
  return {
    id: 1,
    ...seed,
    announcements: [
      ...(seed.announcements ?? []),
      { text: 'Entregamos para todo o Brasil', isExample: false },
    ],
    megaMenus: [
      ...(seed.megaMenus ?? []),
      {
        category: firmas,
        columns: [
          {
            title: 'A loja',
            links: [
              {
                link: {
                  type: 'reference',
                  reference: { relationTo: 'pages', value: aboutPage },
                  label: 'Sobre nós',
                },
              },
              // página despublicada (sem documento): não vira link
              {
                link: {
                  type: 'reference',
                  reference: { relationTo: 'pages', value: 4 },
                  label: 'Rascunho',
                },
              },
            ],
          },
        ],
        isExample: false,
      },
    ],
    updatedAt: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
  }
}

async function clientProps(env: 'production' | 'development'): Promise<ClientProps> {
  vi.stubEnv('NODE_ENV', env)
  data.header = seededHeader()
  const element = (await Header()) as ReactElement<ClientProps>
  return element.props
}

afterEach(() => vi.unstubAllEnvs())

describe('Header (servidor): o que vai para o componente de cliente', () => {
  test('produção: nenhum texto de exemplo nos dados do cliente', async () => {
    const props = await clientProps('production')
    expect(props.isProduction).toBe(true)
    expect(findLeftovers(JSON.stringify(props), 'home')).toEqual([])

    const { header } = props
    expect(header.announcements).toEqual([
      { text: 'Entregamos para todo o Brasil', isExample: false },
    ])
    expect(header.megaMenus).toHaveLength(1)
    expect(header.institutional).toBeUndefined()
    expect(header.searchSuggestions).toBeUndefined()
    expect(header.extras).toEqual({ showFavorites: false, exampleWhatsapp: null })
  })

  test('links viram endereço e texto: sem o documento da página nem o da categoria', async () => {
    const props = await clientProps('production')
    const json = JSON.stringify(props)
    expect(json).not.toContain(PAGE_BODY)
    expect(json).not.toContain('createdAt')

    const menu = props.header.megaMenus![0]!
    expect(menu.category).toBe(1)
    expect(menu.columns).toEqual([
      {
        title: 'A loja',
        links: [{ link: { type: 'custom', url: '/sobre', label: 'Sobre nós', newTab: false } }],
      },
    ])
  })

  test('desenvolvimento: o exemplo segue para o cliente (com selo), então o filtro acima não é vazio', async () => {
    const props = await clientProps('development')
    expect(props.isProduction).toBe(false)
    expect(findLeftovers(JSON.stringify(props), 'home').length).toBeGreaterThan(0)
    expect(props.header.megaMenus!.length).toBeGreaterThan(1)
    expect(props.header.extras?.showFavorites).toBe(true)
    expect(props.header.searchSuggestions?.isExample).toBe(true)
  })
})

describe('toClientHeader', () => {
  test('submenu cuja categoria foi apagada (categoria null) sai, sem erro', () => {
    const columns = [
      {
        title: 'Por linha',
        links: [{ link: { type: 'custom' as const, url: '/shop', label: 'Tudo' } }],
      },
    ]
    const header: HeaderDoc = {
      id: 1,
      megaMenus: [
        { category: null, columns, isExample: false },
        { category: firmas, columns, isExample: false },
      ],
    }
    for (const isProduction of [true, false]) {
      const menus = toClientHeader(header, isProduction).megaMenus ?? []
      expect(menus.map(({ category }) => category)).toEqual([1])
    }
  })
})
