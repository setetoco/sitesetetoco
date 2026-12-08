// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import type { ReactElement } from 'react'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

// Só a escolha dos produtos importa aqui: os componentes de tela ficam de fora.
vi.mock('@/blocks/Carousel/Component.client', () => ({ CarouselClient: () => null }))
vi.mock('@/components/CollectionArchive', () => ({ CollectionArchive: () => null }))
vi.mock('@/components/RichText', () => ({ RichText: () => null }))

import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { CarouselBlock } from '@/blocks/Carousel/Component'
import type { Product } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Os blocos de produtos do CMS (Carrossel e Arquivo, "por coleção") mostram só produto
 * publicado: o rascunho de um produto novo não aparece na loja antes de publicar (achado F12).
 */
let payload: Payload
const startedAt = new Date()
let categoryId: number
let publishedId: number

/** Os produtos que o bloco passa para o componente da tela, achados na árvore do React. */
const productsIn = (node: unknown): Product[] => {
  const element = node as ReactElement<{
    products?: Product[]
    posts?: Product[]
    children?: unknown
  }>
  if (!element || typeof element !== 'object') return []
  const own = element.props?.products ?? element.props?.posts
  if (own) return own
  const children = element.props?.children
  return (Array.isArray(children) ? children : [children]).flatMap(productsIn)
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload)
  categoryId = (
    await payload.create({
      collection: 'categories',
      data: { title: `Blocos ${Date.now()}`, slug: `blocos-${Date.now()}` },
    })
  ).id
  const product = async (title: string, status: 'draft' | 'published') =>
    (
      await payload.create({
        collection: 'products',
        draft: status === 'draft',
        data: {
          gallery: [{ image }],
          title,
          slug: `blocos-${status}-${Date.now()}`,
          _status: status,
          categories: [categoryId],
          ...shippingData(),
          inventory: 5,
          priceInBRLEnabled: true,
          priceInBRL: 1000,
        },
        context: { disableRevalidate: true },
      })
    ).id
  publishedId = await product('Vela publicada dos blocos', 'published')
  await product('Vela rascunho dos blocos', 'draft')
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('blocos de produtos por coleção', () => {
  test('Carrossel: só o publicado', async () => {
    const tree = await CarouselBlock({
      blockType: 'carousel',
      populateBy: 'collection',
      relationTo: 'products',
      categories: [categoryId],
      limit: 10,
    } as never)
    expect(productsIn(tree).map((p) => p.id)).toEqual([publishedId])
  })

  test('Arquivo: só o publicado', async () => {
    const tree = await ArchiveBlock({
      blockType: 'archive',
      populateBy: 'collection',
      relationTo: 'products',
      categories: [categoryId],
      limit: 10,
    } as never)
    expect(productsIn(tree).map((p) => p.id)).toEqual([publishedId])
  })
})

describe('blocos de produtos por seleção', () => {
  // A página lê os blocos como o público: o produto escolhido que virou rascunho chega só como
  // número (sem acesso) ou como documento não publicado. Nenhum dos dois vira cartão.
  const published = { id: 1, _status: 'published', title: 'Publicada' } as unknown as Product
  const draft = { id: 2, _status: 'draft', title: 'Rascunho' } as unknown as Product
  const selectedDocs = [
    { relationTo: 'products', value: published },
    { relationTo: 'products', value: 17 },
    { relationTo: 'products', value: draft },
  ]

  test('Carrossel: só os escolhidos publicados', async () => {
    const tree = await CarouselBlock({ blockType: 'carousel', populateBy: 'selection', selectedDocs } as never)
    expect(productsIn(tree).map((p) => p.id)).toEqual([1])
  })

  test('Arquivo: só os escolhidos publicados', async () => {
    const tree = await ArchiveBlock({ blockType: 'archive', populateBy: 'selection', selectedDocs } as never)
    expect(productsIn(tree).map((p) => p.id)).toEqual([1])
  })
})
