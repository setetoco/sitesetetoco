// @vitest-environment node
import { NextRequest } from 'next/server'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/carrinho/estoque/route'
import type { Product, Variant } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 9, tarefa 3: o estoque atual das linhas do carrinho
 * (`GET /carrinho/estoque?produtos=…&variacoes=…`), para a linha mostrar o
 * limite certo depois de uma ação que falhou. Todo id pedido volta: o publicado
 * e fora da lixeira com o estoque dele, o resto com 0 (a variação também quando
 * o produto dela saiu de venda); só id → estoque. No banco de teste, com o
 * carimbo do teste.
 */

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let photo: number

const ids = {} as Record<
  | 'published'
  | 'draft'
  | 'trashed'
  | 'withVariants'
  | 'variant'
  | 'draftVariant'
  | 'trashedVariant'
  | 'variantOfDraft'
  | 'variantOfTrashed'
  | 'variantOfDeleted',
  number
>

const product = async (name: string, data: Partial<Product> = {}) =>
  (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela ${name} estoque ${stamp}`,
        slug: `${name}-estoque-${stamp}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 2990,
        inventory: 4,
        _status: 'published',
        ...shippingData(),
        ...data,
      },
      context,
    })
  ).id

const variant = async (option: number, data: Partial<Variant> = {}) =>
  (
    await payload.create({
      collection: 'variants',
      data: {
        product: ids.withVariants,
        options: [option],
        inventory: 2,
        priceInBRLEnabled: true,
        priceInBRL: 990,
        _status: 'published',
        ...shippingData(),
        ...data,
      },
      context,
    })
  ).id

const trash = (collection: 'products' | 'variants', id: number) =>
  payload.update({ collection, id, data: { deletedAt: new Date().toISOString() }, context })

const get = (query: string) =>
  route.GET(new NextRequest(new URL(`http://localhost/carrinho/estoque${query}`)))

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload, 'Foto do estoque de teste')

  ids.published = await product('publicada')
  ids.draft = await product('rascunho', { _status: 'draft' })
  ids.trashed = await product('lixeira')
  await trash('products', ids.trashed)

  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `tamanho-estoque-${stamp}`, label: 'Tamanho' },
    context,
  })
  const option = async (value: string) =>
    (
      await payload.create({
        collection: 'variantOptions',
        data: { variantType: type.id, label: value.toUpperCase(), value },
        context,
      })
    ).id
  const [small, medium, large] = [await option('p'), await option('m'), await option('g')]
  ids.withVariants = await product('com-variacao', {
    enableVariants: true,
    variantTypes: [type.id],
    inventory: 0,
  })
  ids.variant = await variant(small)
  ids.draftVariant = await variant(medium, { _status: 'draft', inventory: 5 })
  ids.trashedVariant = await variant(large, { inventory: 6 })
  await trash('variants', ids.trashedVariant)

  // Variações publicadas e com estoque, de um produto que saiu de venda.
  const parent = (name: string, data: Partial<Product> = {}) =>
    product(name, { enableVariants: true, variantTypes: [type.id], inventory: 0, ...data })
  const draftParent = await parent('pai-rascunho', { _status: 'draft' })
  ids.variantOfDraft = await variant(small, { product: draftParent, inventory: 7 })
  const trashedParent = await parent('pai-lixeira')
  ids.variantOfTrashed = await variant(small, { product: trashedParent, inventory: 8 })
  await trash('products', trashedParent)
  const deletedParent = await parent('pai-apagado')
  ids.variantOfDeleted = await variant(small, { product: deletedParent, inventory: 9 })
  await payload.delete({ collection: 'products', id: deletedParent, context })
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

describe('GET /carrinho/estoque', () => {
  test('publicados: o estoque de cada id pedido, produto e variação', async () => {
    const response = await get(
      `?produtos=${ids.published},${ids.withVariants}&variacoes=${ids.variant}`,
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      produtos: { [ids.published]: 4, [ids.withVariants]: 0 },
      variacoes: { [ids.variant]: 2 },
    })
  })

  // Fora de venda responde 0 (e não some): para a linha do carrinho, id ausente é
  // só "não pedido", nunca "talvez ainda à venda".
  const missing = 2_000_000_000

  test.each([
    ['rascunho', () => [ids.draft, ids.draftVariant]],
    ['na lixeira', () => [ids.trashed, ids.trashedVariant]],
    ['que não existe', () => [missing, missing]],
  ])('id %s: estoque 0, produto e variação', async (_, pair) => {
    const [productId, variantId] = pair()
    const response = await get(`?produtos=${productId}&variacoes=${variantId}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      produtos: { [productId]: 0 },
      variacoes: { [variantId]: 0 },
    })
  })

  test.each([
    ['em rascunho', () => ids.variantOfDraft],
    ['na lixeira', () => ids.variantOfTrashed],
    ['apagado de vez', () => ids.variantOfDeleted],
  ])('variação publicada de produto %s: estoque 0', async (_, variantId) => {
    const response = await get(`?variacoes=${variantId()}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ produtos: {}, variacoes: { [variantId()]: 0 } })
  })

  test('variação publicada de produto publicado: o estoque dela, sem o produto na resposta', async () => {
    const response = await get(`?variacoes=${ids.variant},${ids.variantOfDraft}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      produtos: {},
      variacoes: { [ids.variant]: 2, [ids.variantOfDraft]: 0 },
    })
  })

  test('duas consultas no máximo: as variações e uma só de produtos (pedidos + donos)', async () => {
    const find = vi.spyOn(payload, 'find')
    await get(`?produtos=${ids.published}&variacoes=${ids.variant},${ids.variantOfDraft}`)
    expect(find.mock.calls.map(([{ collection }]) => collection)).toEqual(['variants', 'products'])
  })

  test('todo id pedido volta: o publicado com o estoque dele, os fora de venda com 0', async () => {
    const response = await get(
      `?produtos=${ids.draft},${ids.published},${ids.trashed},${missing}` +
        `&variacoes=${ids.trashedVariant},${ids.variant},${ids.draftVariant},${missing}`,
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      produtos: { [ids.published]: 4, [ids.draft]: 0, [ids.trashed]: 0, [missing]: 0 },
      variacoes: { [ids.variant]: 2, [ids.draftVariant]: 0, [ids.trashedVariant]: 0, [missing]: 0 },
    })
  })

  test('só id → número: nada de nome, preço, status ou outro campo', async () => {
    const response = await get(`?produtos=${ids.published}&variacoes=${ids.variant}`)
    const text = await response.text()
    expect(Object.keys(JSON.parse(text))).toEqual(['produtos', 'variacoes'])
    expect(text).toBe(
      JSON.stringify({ produtos: { [ids.published]: 4 }, variacoes: { [ids.variant]: 2 } }),
    )
  })

  test('sem ids: 200 vazio, sem ir ao banco', async () => {
    const find = vi.spyOn(payload, 'find')
    for (const query of ['', '?produtos=&variacoes=']) {
      const response = await get(query)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ produtos: {}, variacoes: {} })
    }
    expect(find).not.toHaveBeenCalled()
  })

  test('cache curto e público: Cache-Control public, max-age=10', async () => {
    const response = await get(`?produtos=${ids.published}`)
    expect(response.headers.get('cache-control')).toBe('public, max-age=10')
  })

  test('50 ids no total (produtos + variações): ainda 200', async () => {
    const many = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => from + i).join(',')
    const response = await get(`?produtos=${ids.published},${many(1, 29)}&variacoes=${many(1, 20)}`)
    expect(response.status).toBe(200)
    expect((await response.json()).produtos[ids.published]).toBe(4)
  })

  const fiftyOne = `?produtos=${Array.from({ length: 30 }, (_, i) => i + 1).join(',')}&variacoes=${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}`

  test.each([
    ['texto', '?produtos=abc'],
    ['negativo', '?produtos=-1'],
    ['zero', '?variacoes=0'],
    ['decimal', '?produtos=1.5'],
    ['notação científica', '?produtos=1e3'],
    ['espaço', '?produtos=%201'],
    ['vírgula sobrando', '?produtos=1,,2'],
    ['acima do maior id do banco', '?variacoes=2147483648'],
    ['texto entre válidos', '?produtos=1&variacoes=2,x'],
    ['51 ids no total', fiftyOne],
  ])('id inválido (%s): 400 com mensagem, sem ir ao banco', async (_, query) => {
    const find = vi.spyOn(payload, 'find')
    const response = await get(query)
    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: expect.any(String) })
    expect(find).not.toHaveBeenCalled()
  })

  test('erro do banco: 500 com mensagem genérica, sem detalhe; o detalhe vai para o log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(payload, 'find').mockRejectedValueOnce(new Error(`detalhe interno ${stamp}`))
    const response = await get(`?produtos=${ids.published}`)
    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({ error: expect.any(String) })
    expect(text).not.toContain('detalhe interno')
    expect(log).toHaveBeenCalled()
  })

  test('só GET: a rota não exporta POST, PUT, PATCH nem DELETE (o Next responde 405)', () => {
    expect(Object.keys(route)).toEqual(['GET'])
  })
})
