import { revalidatePath, revalidateTag } from 'next/cache'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
  Payload,
} from 'payload'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { BEST_SELLERS, loadShowcase, pickShowcase, saoPauloDayKey } from '@/lib/showcase'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'

/**
 * Etapa 6, tarefa 10: a vitrine da home (spec "Comportamentos 3"). Com ≥ 8
 * produtos diferentes vendidos (pedidos pagos dos últimos 30 dias), mostra os
 * mais vendidos; abaixo disso, um sorteio entre produtos publicados com
 * estoque, que troca uma vez por dia (dia de São Paulo).
 */

/** `n` produtos vendidos: o id 1 vendeu 1, o 2 vendeu 2… */
const salesOf = (n: number) => new Map(Array.from({ length: n }, (_, i) => [i + 1, i + 1]))
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)

describe('pickShowcase: mais vendidos ou sorteio do dia', () => {
  test('constantes do spec: 8 produtos, 30 dias, até 8 cards', () => {
    expect(BEST_SELLERS).toEqual({ minDistinctProducts: 8, windowDays: 30, limit: 8 })
  })

  test('7 produtos vendidos ainda é sorteio (nada de "mais vendidos" inventado)', () => {
    const result = pickShowcase({
      sales: salesOf(7),
      candidates: range(100, 120),
      dayKey: '2026-11-04',
    })
    expect(result.mode).toBe('picked')
    expect(result.ids.every((id) => id >= 100)).toBe(true)
  })

  test('8 produtos vendidos: mais vendidos por quantidade (desempate pelo menor id), até 8', () => {
    const sales = new Map([
      [10, 3],
      [11, 9],
      [12, 3],
      [13, 1],
      [14, 5],
      [15, 2],
      [16, 7],
      [17, 3],
      [18, 1],
    ])
    expect(pickShowcase({ sales, candidates: [], dayKey: '2026-11-04' })).toEqual({
      mode: 'bestSellers',
      ids: [11, 16, 14, 10, 12, 17, 15, 13],
    })
  })

  test('mesmo dia → mesma lista; outro dia → outra ordem', () => {
    const candidates = range(1, 30)
    const today = pickShowcase({ sales: new Map(), candidates, dayKey: '2026-11-04' })
    // a ordem de entrada não muda o sorteio
    const again = pickShowcase({
      sales: new Map(),
      candidates: [...candidates].reverse(),
      dayKey: '2026-11-04',
    })
    const tomorrow = pickShowcase({ sales: new Map(), candidates, dayKey: '2026-11-05' })
    expect(today.ids).toHaveLength(BEST_SELLERS.limit)
    expect(new Set(today.ids).size).toBe(BEST_SELLERS.limit)
    expect(today.ids.every((id) => candidates.includes(id))).toBe(true)
    expect(again.ids).toEqual(today.ids)
    expect(tomorrow.ids).not.toEqual(today.ids)
    // é sorteio, não os primeiros da lista
    expect(today.ids).not.toEqual(range(1, 8))
  })

  test('poucos candidatos: mostra os que existem; nenhum → lista vazia', () => {
    const few = pickShowcase({ sales: new Map(), candidates: [5, 3], dayKey: '2026-11-04' })
    expect([...few.ids].sort()).toEqual([3, 5])
    expect(pickShowcase({ sales: new Map(), candidates: [], dayKey: '2026-11-04' })).toEqual({
      mode: 'picked',
      ids: [],
    })
  })
})

describe('saoPauloDayKey: o dia do sorteio é o de São Paulo', () => {
  test('23h30 em São Paulo ainda é o dia anterior ao do UTC', () => {
    expect(saoPauloDayKey(new Date('2026-11-05T02:30:00Z'))).toBe('2026-11-04')
  })

  test('meia-noite e meia em São Paulo já é o dia seguinte', () => {
    expect(saoPauloDayKey(new Date('2026-11-05T03:30:00Z'))).toBe('2026-11-05')
  })
})

describe('produtos: salvar ou apagar atualiza a vitrine e a home', () => {
  const hooks = async () => {
    const { ProductsCollection } = await import('@/collections/Products')
    const collection = ProductsCollection({
      defaultCollection: { slug: 'products', fields: [] },
    } as never) as CollectionConfig
    const afterChange = collection.hooks?.afterChange ?? []
    const afterDelete = collection.hooks?.afterDelete ?? []
    expect(afterChange).toHaveLength(1)
    expect(afterDelete).toHaveLength(1)
    return { afterChange: afterChange[0]!, afterDelete: afterDelete[0]! }
  }
  type Args = Parameters<CollectionAfterChangeHook>[0] & Parameters<CollectionAfterDeleteHook>[0]
  const args = (
    status: 'draft' | 'published',
    context: Record<string, unknown> = {},
    previousStatus?: 'draft' | 'published',
  ) =>
    ({
      doc: { id: 1, _status: status },
      previousDoc: previousStatus ? { id: 1, _status: previousStatus } : undefined,
      req: { context },
    }) as unknown as Args
  const calls = () => {
    const result = {
      tag: vi.mocked(revalidateTag).mock.calls,
      path: vi.mocked(revalidatePath).mock.calls,
    }
    return JSON.parse(JSON.stringify(result)) as typeof result
  }
  const reset = () => {
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
  }

  test('produto publicado: revalida a tag home-showcase e a home; com disableRevalidate, não', async () => {
    const { afterChange, afterDelete } = await hooks()
    reset()
    afterChange(args('published'))
    afterDelete(args('published'))
    expect(calls()).toEqual({
      tag: [
        ['home-showcase', 'max'],
        ['home-showcase', 'max'],
      ],
      path: [['/'], ['/']],
    })
    reset()
    afterChange(args('published', { disableRevalidate: true }))
    afterDelete(args('published', { disableRevalidate: true }))
    expect(calls()).toEqual({ tag: [], path: [] })
  })

  test('despublicar revalida; rascunho novo (a tela "criar" do painel grava ao abrir) não', async () => {
    const { afterChange, afterDelete } = await hooks()
    reset()
    afterChange(args('draft', {}, 'published'))
    expect(calls().tag).toEqual([['home-showcase', 'max']])
    reset()
    // o painel cria o rascunho durante a renderização: lá, revalidar lança erro
    afterChange(args('draft'))
    afterChange(args('draft', {}, 'draft'))
    afterDelete(args('draft'))
    expect(calls()).toEqual({ tag: [], path: [] })
  })
})

describe('loadShowcase: vendas e produtos no banco de teste', () => {
  let payload: Payload
  const startedAt = new Date()
  const stamp = startedAt.getTime()
  const context = { disableRevalidate: true }
  let media: number | undefined
  const ids = {} as {
    inStock: number
    soldOut: number
    draft: number
    withVariants: number
    variantsSoldOut: number
    category: number
  }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const category = await payload.create({
      collection: 'categories',
      data: { title: `Categoria de teste ${stamp}`, slug: `categoria-teste-${stamp}` },
      context,
    })
    ids.category = category.id
    const photo = await fakeMedia(payload, 'Foto da vela de teste')
    media = photo
    // foto já no Cloudinary: o card usa o id público
    await payload.db.updateOne({
      collection: 'media',
      id: photo,
      data: { cloudinaryPublicId: `teste/vela-${stamp}` },
    })
    const product = (slug: string, data: Record<string, unknown>) =>
      payload
        .create({
          collection: 'products',
          data: {
            title: `Produto ${slug}`,
            slug: `${slug}-${stamp}`,
            layout: [],
            gallery: [{ image: photo }],
            priceInBRLEnabled: true,
            priceInBRL: 1290,
            _status: 'published',
            ...data,
          },
          context,
        })
        .then((doc) => doc.id)
    ids.inStock = await product('com-estoque', { inventory: 3, categories: [category.id] })
    ids.soldOut = await product('esgotado', { inventory: 0 })
    ids.draft = await product('rascunho', { inventory: 3, _status: 'draft' })
    const type = await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-${stamp}`, label: 'Tamanho' },
      context,
    })
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type.id, label: 'P', value: 'p' },
      context,
    })
    const variant = (productId: number, inventory: number) =>
      payload.create({
        collection: 'variants',
        data: {
          product: productId,
          options: [option.id],
          inventory,
          priceInBRLEnabled: true,
          priceInBRL: 990,
          _status: 'published',
        },
        context,
      })
    const withVariants = { enableVariants: true, variantTypes: [type.id], inventory: 0 }
    ids.withVariants = await product('com-variacao', withVariants)
    await variant(ids.withVariants, 2)
    ids.variantsSoldOut = await product('variacao-esgotada', withVariants)
    await variant(ids.variantsSoldOut, 0)

    const order = (status: string, items: { product: number; quantity: number }[]) =>
      payload.create({
        collection: 'orders',
        data: {
          amount: 1000,
          currency: 'BRL',
          customerEmail: 'teste@exemplo.com.br',
          status,
          items,
        },
        context,
      } as never)
    await order('processing', [
      { product: ids.inStock, quantity: 2 },
      { product: ids.soldOut, quantity: 1 },
    ])
    await order('completed', [{ product: ids.inStock, quantity: 1 }])
    // não pagos ou devolvidos: não contam
    await order('cancelled', [{ product: ids.inStock, quantity: 50 }])
    await order('refunded', [{ product: ids.soldOut, quantity: 50 }])
    // produto que saiu da loja: a venda não conta
    await order('processing', [{ product: ids.draft, quantity: 4 }])
  })

  afterAll(async () => {
    // sem o id público, a limpeza apaga a mídia só no banco (sem chamar o Cloudinary)
    if (media) {
      await payload.db.updateOne({
        collection: 'media',
        id: media,
        data: { cloudinaryPublicId: null },
      })
    }
    await deleteDocsCreatedSince(startedAt)
  })

  test('soma as quantidades dos pedidos pagos (em processamento ou concluídos)', async () => {
    const { sales } = await loadShowcase(payload, new Date())
    expect(sales.get(ids.inStock)).toBe(3)
    expect(sales.get(ids.soldOut)).toBe(1)
    expect(sales.has(ids.draft)).toBe(false)
  })

  test('pedido com mais de 30 dias não conta', async () => {
    const later = new Date(Date.now() + (BEST_SELLERS.windowDays + 1) * 24 * 60 * 60 * 1000)
    const { sales } = await loadShowcase(payload, later)
    expect(sales.has(ids.inStock)).toBe(false)
    expect(sales.has(ids.soldOut)).toBe(false)
  })

  test('produtos publicados com preço, com a 1ª foto, a categoria e o estoque', async () => {
    const { products } = await loadShowcase(payload, new Date())
    expect(products.get(ids.inStock)).toEqual({
      id: ids.inStock,
      slug: `com-estoque-${stamp}`,
      title: 'Produto com-estoque',
      cents: 1290,
      category: `Categoria de teste ${stamp}`,
      image: { publicId: `teste/vela-${stamp}`, alt: 'Foto da vela de teste' },
      hasVariants: false,
      inStock: true,
    })
    expect(products.get(ids.soldOut)).toMatchObject({ inStock: false, hasVariants: false })
    expect(products.has(ids.draft)).toBe(false)
  })

  test('com variação: tem estoque se alguma variação publicada tem estoque', async () => {
    const { products } = await loadShowcase(payload, new Date())
    expect(products.get(ids.withVariants)).toMatchObject({ hasVariants: true, inStock: true })
    expect(products.get(ids.variantsSoldOut)).toMatchObject({ hasVariants: true, inStock: false })
  })
})
