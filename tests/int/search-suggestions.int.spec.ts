// @vitest-environment node
import { NextRequest } from 'next/server'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/busca/sugestoes/route'
import { searchProductIds } from '@/lib/search/query'
import type { Product } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 7B, tarefa 23: as sugestões da paleta de busca do cabeçalho
 * (`GET /busca/sugestoes?q=`). Mesma busca e mesma ordem da `/shop?q=`
 * (o total é o "Ver todos os N resultados"), no máximo 5 produtos, só os
 * publicados. No banco de teste, com o carimbo do teste.
 */

// a consulta de verdade, com espião (para ver quando a rota não vai ao banco)
vi.mock('@/lib/search/query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/search/query')>()
  return { ...actual, searchProductIds: vi.fn(actual.searchProductIds) }
})

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let photo: number | undefined
/** Palavra só deste teste (o carimbo em letras): nenhum outro arquivo a tem no índice. */
const UNIQUE = `kz${String(stamp).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)}`
const PUBLIC_ID = `teste/sugestoes-${stamp}`
const ALT = 'Foto das sugestões de teste'

const ids = {} as Record<'soldOut' | 'withVariants' | 'draft' | 'sevenDays', number>
const inStock: number[] = []
const slugOf = new Map<number, string>()

const product = async (name: string, data: Partial<Product> = {}) => {
  const slug = `${name}-sugestoes-${stamp}`
  const doc = await payload.create({
    collection: 'products',
    data: {
      title: `Vela ${name} ${UNIQUE}`,
      slug,
      gallery: [{ image: photo! }],
      priceInBRLEnabled: true,
      priceInBRL: 2990,
      inventory: 3,
      _status: 'published',
      ...shippingData(),
      ...data,
    },
    context,
  })
  slugOf.set(doc.id, slug)
  return doc.id
}

const get = (q?: string) => {
  const url = new URL('http://localhost/busca/sugestoes')
  if (q !== undefined) url.searchParams.set('q', q)
  return route.GET(new NextRequest(url))
}

const body = async (response: Response) =>
  (await response.json()) as {
    total: number
    items: {
      slug: string
      title: string
      cents: number
      priceFrom: boolean
      image?: unknown
      categoryIcon?: string
    }[]
  }

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload, ALT)
  await payload.db.updateOne({
    collection: 'media',
    id: photo,
    data: { cloudinaryPublicId: PUBLIC_ID },
  })

  // o menor id, mas esgotado: vai para o fim (disponíveis antes de esgotados)
  ids.soldOut = await product('esgotada', { inventory: 0 })

  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `tamanho-sugestoes-${stamp}`, label: 'Tamanho' },
    context,
  })
  const option = await payload.create({
    collection: 'variantOptions',
    data: { variantType: type.id, label: 'P', value: 'p' },
    context,
  })
  const category = await payload.create({
    collection: 'categories',
    // a palavra única no nome (não o número: a busca "a <número>" acharia o produto pela categoria)
    data: { title: `Velas sugestões ${UNIQUE}`, slug: `velas-sugestoes-${stamp}`, icon: 'candle' },
    context,
  })
  ids.withVariants = await product('com-variacao', {
    categories: [category.id],
    enableVariants: true,
    variantTypes: [type.id],
    inventory: 0,
  })
  await payload.create({
    collection: 'variants',
    data: {
      product: ids.withVariants,
      options: [option.id],
      inventory: 2,
      priceInBRLEnabled: true,
      priceInBRL: 990,
      _status: 'published',
      ...shippingData(),
    },
    context,
  })
  inStock.push(ids.withVariants)
  for (const name of ['um', 'dois', 'tres', 'quatro', 'cinco']) inStock.push(await product(name))

  ids.draft = await product('rascunho', { _status: 'draft' })
  // sem a palavra única: não entra nas contagens acima; o carimbo é o número só deste teste
  ids.sevenDays = await product('sete-dias', { title: `Vela 7 dias ${stamp}` })
})

afterEach(() => {
  vi.mocked(searchProductIds).mockClear()
  vi.restoreAllMocks()
})

afterAll(async () => {
  // sem o id público, a limpeza apaga a mídia só no banco (sem chamar o Cloudinary)
  if (photo) {
    await payload.db.updateOne({
      collection: 'media',
      id: photo,
      data: { cloudinaryPublicId: null },
    })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('GET /busca/sugestoes', () => {
  test('no máximo 5 produtos; o total conta todos os achados (o da /shop?q=)', async () => {
    const response = await get(UNIQUE)
    expect(response.status).toBe(200)
    const { total, items } = await body(response)
    // 6 disponíveis + 1 esgotado; o rascunho não conta
    expect(total).toBe(7)
    expect(items).toHaveLength(5)
  })

  test('ordem da /shop: mais parecido, depois disponíveis antes de esgotados, depois id', async () => {
    const { items } = await body(await get(UNIQUE))
    expect(items.map(({ slug }) => slug)).toEqual(inStock.slice(0, 5).map((id) => slugOf.get(id)))
  })

  test('digitar aos poucos: "ve" (2 letras, pedaço) já acha as velas', async () => {
    const { total, items } = await body(await get('ve'))
    expect(total).toBeGreaterThanOrEqual(7)
    expect(items.length).toBeGreaterThan(0)
  })

  test('rascunho fora', async () => {
    const { total, items } = await body(await get(`rascunho ${UNIQUE}`))
    expect(total).toBe(0)
    expect(items).toEqual([])
  })

  test('só os campos da paleta: slug, nome, preço "a partir de", foto e o desenho da categoria', async () => {
    const { items } = await body(await get(UNIQUE))
    expect(items[0]).toEqual({
      slug: slugOf.get(ids.withVariants),
      title: `Vela com-variacao ${UNIQUE}`,
      cents: 990,
      priceFrom: true,
      image: { publicId: PUBLIC_ID, alt: ALT },
      // o desenho da categoria: o substituto da miniatura quando falta foto
      categoryIcon: 'candle',
    })
    expect(items[1]).toEqual({
      slug: slugOf.get(inStock[1]!),
      title: `Vela um ${UNIQUE}`,
      cents: 2990,
      priceFrom: false,
      image: { publicId: PUBLIC_ID, alt: ALT },
    })
  })

  test('cache curto e público: Cache-Control public, max-age=30', async () => {
    const response = await get(UNIQUE)
    expect(response.headers.get('cache-control')).toBe('public, max-age=30')
  })

  test('q de 500 caracteres: 200, só os primeiros 64 contam, no máximo 5', async () => {
    const response = await get(`${UNIQUE} ${'a '.repeat(250)}`)
    expect(response.status).toBe(200)
    const { total, items } = await body(response)
    expect(total).toBe(7)
    expect(items).toHaveLength(5)
  })

  test('"a 7" busca como a /shop?q= (a palavra vazia sai, o número fica) e acha a vela de 7 dias', async () => {
    const { total, items } = await body(await get('a 7'))
    expect(searchProductIds).toHaveBeenCalledTimes(1)
    expect(total).toBeGreaterThanOrEqual(1)
    expect(items.length).toBeGreaterThan(0)

    // com o número só deste teste: a vela, e só ela
    const mine = await body(await get(`a ${stamp}`))
    expect(mine.items.map(({ slug }) => slug)).toEqual([slugOf.get(ids.sevenDays)])
  })

  test.each([
    ['sem q', undefined],
    ['vazio', ''],
    ['uma letra', 'v'],
    ['só palavras vazias', 'de para o'],
    ['só pontuação', '- / ?'],
  ])('nenhuma palavra que conta (%s): vazio, sem ir ao banco', async (_, q) => {
    const response = await get(q)
    expect(response.status).toBe(200)
    expect(await body(response)).toEqual({ total: 0, items: [] })
    expect(searchProductIds).not.toHaveBeenCalled()
  })

  test('erro: 500 com mensagem genérica, sem detalhe; o detalhe vai para o log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(searchProductIds).mockRejectedValueOnce(new Error(`detalhe interno ${stamp}`))
    const response = await get(UNIQUE)
    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({ error: expect.any(String) })
    expect(text).not.toContain('detalhe interno')
    expect(log).toHaveBeenCalled()
  })

  test('só GET: a rota não exporta POST, PUT, PATCH nem DELETE (o Next responde 405)', () => {
    // só a API pública do módulo: o 405 em si é do Next (tests/e2e, se um dia precisar)
    expect(Object.keys(route)).toEqual(['GET'])
  })
})
