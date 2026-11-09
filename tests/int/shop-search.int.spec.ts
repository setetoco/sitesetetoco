import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { getCategorySlug } from '@/lib/catalog/getCategorySlug'
import { searchProducts } from '@/lib/catalog/search'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'

/**
 * Etapa 7, tarefa 13: no banco de teste, a busca provisória da `/shop?q=` (até
 * a 7B) acha pelo nome, só produto publicado, todos com a mesma nota; e o id da categoria do link antigo vira o slug dela. O banco é
 * compartilhado: o termo leva o carimbo do teste.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
const term = `zqx${stamp}`
const ids = {} as Record<'byTitle' | 'byDescription' | 'draft' | 'category', number>

const richText = (text: string) => ({
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [
          { type: 'text', text, version: 1, detail: 0, format: 0, mode: 'normal', style: '' },
        ],
        direction: 'ltr' as const,
        format: '' as const,
        indent: 0,
        version: 1,
      },
    ],
    direction: 'ltr' as const,
    format: '' as const,
    indent: 0,
    version: 1,
  },
})

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto da busca de teste')
  const product = (slug: string, data: Record<string, unknown>) =>
    payload
      .create({
        collection: 'products',
        data: {
          title: `Produto ${slug} ${stamp}`,
          slug: `${slug}-busca-${stamp}`,
          layout: [],
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          priceInBRL: 1290,
          inventory: 3,
          _status: 'published',
          ...data,
        },
        context,
      })
      .then((doc) => doc.id)

  ids.byTitle = await product('nome', { title: `Vela ${term} de sete dias` })
  ids.byDescription = await product('descricao', {
    description: richText(`Feita à mão, com ${term} no pavio.`),
  })
  ids.draft = await product('rascunho', { title: `Rascunho ${term}`, _status: 'draft' })
  ids.category = (
    await payload.create({
      collection: 'categories',
      data: { title: `Categoria busca ${stamp}`, slug: `categoria-busca-${stamp}` },
      context,
    })
  ).id
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('searchProducts (provisória, até a 7B)', () => {
  test('acha pelo nome, só publicado, todos com a mesma nota', async () => {
    const found = await searchProducts(term)
    expect([...found.keys()]).toEqual([ids.byTitle])
    expect([...found.values()]).toEqual([1])
  })

  test('a descrição fica de fora: richText é jsonb (o like quebra no Postgres) e a 7B não a indexa', async () => {
    expect((await searchProducts(term)).has(ids.byDescription)).toBe(false)
  })

  test('cada palavra precisa estar no nome, em qualquer ordem', async () => {
    expect([...(await searchProducts(`sete ${term}`)).keys()]).toEqual([ids.byTitle])
    expect((await searchProducts(`${term} ogum`)).size).toBe(0)
  })

  test('maiúscula não importa', async () => {
    expect([...(await searchProducts(term.toUpperCase())).keys()]).toContain(ids.byTitle)
  })

  test('nada achado → vazio', async () => {
    expect((await searchProducts(`${term}nada`)).size).toBe(0)
  })
})

describe('getCategorySlug (link antigo /shop?category=<id>)', () => {
  test('id da categoria → slug; id inexistente → null', async () => {
    expect(await getCategorySlug(ids.category)).toBe(`categoria-busca-${stamp}`)
    expect(await getCategorySlug(2_000_000_000)).toBeNull()
  })
})
