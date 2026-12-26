import { revalidatePath, revalidateTag } from 'next/cache'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
  Payload,
} from 'payload'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import {
  revalidateShowcaseOnChange,
  revalidateShowcaseOnDelete,
} from '@/collections/Products/revalidateShowcase'
import {
  BEST_SELLERS,
  buildShowcase,
  loadShowcase,
  pickShowcase,
  type ShowcaseProduct,
} from '@/lib/showcase'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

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

describe('buildShowcase: do que o banco devolve à vitrine pronta', () => {
  const item = (id: number, over: Partial<ShowcaseProduct> = {}): ShowcaseProduct => ({
    id,
    slug: `produto-${id}`,
    title: `Produto ${id}`,
    cents: 1000 + id,
    hasVariants: false,
    inStock: true,
    ...over,
  })
  const catalog = (items: ShowcaseProduct[]) => new Map(items.map((p) => [p.id, p]))

  test('sorteio: só produtos com estoque entram', () => {
    const products = catalog([...range(1, 9).map((id) => item(id)), item(10, { inStock: false })])
    const { mode, products: shown } = buildShowcase({
      sales: new Map(),
      products,
      dayKey: '2026-11-04',
    })
    expect(mode).toBe('picked')
    expect(shown).toHaveLength(BEST_SELLERS.limit)
    expect(shown.map((p) => p.id)).not.toContain(10)
    // produtos inteiros, na ordem do sorteio
    expect(shown[0]).toEqual(products.get(shown[0]!.id))
  })

  test('mais vendidos: os produtos na ordem das vendas, esgotado incluído', () => {
    const products = catalog([...range(1, 8).map((id) => item(id)), item(9, { inStock: false })])
    const sales = new Map(range(1, 9).map((id) => [id, id]))
    const { mode, products: shown } = buildShowcase({ sales, products, dayKey: '2026-11-04' })
    expect(mode).toBe('bestSellers')
    expect(shown.map((p) => p.id)).toEqual([9, 8, 7, 6, 5, 4, 3, 2])
    expect(shown[0]).toEqual(item(9, { inStock: false }))
  })

  test('venda de produto que não está no catálogo fica de fora', () => {
    const products = catalog(range(1, 7).map((id) => item(id)))
    const sales = new Map([...range(1, 7).map((id) => [id, 1] as const), [99, 50] as const])
    const { mode, products: shown } = buildShowcase({ sales, products, dayKey: '2026-11-04' })
    expect(mode).toBe('bestSellers')
    expect(shown.map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
})

describe('produtos e variações: salvar ou apagar atualiza a vitrine e a home', () => {
  const afterChange = revalidateShowcaseOnChange
  const afterDelete = revalidateShowcaseOnDelete
  type Args = Parameters<CollectionAfterChangeHook>[0] & Parameters<CollectionAfterDeleteHook>[0]
  const args = (
    status: 'draft' | 'published',
    context: Record<string, unknown> = {},
    previousStatus?: 'draft' | 'published',
    query: Record<string, unknown> = {},
  ) =>
    ({
      doc: { id: 1, _status: status },
      previousDoc: previousStatus ? { id: 1, _status: previousStatus } : undefined,
      req: { context, query },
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

  test('os dois hooks estão em produtos e em variações (estoque e preço da variação mudam o card)', async () => {
    const { collections } = await config
    for (const slug of ['products', 'variants']) {
      const collection = collections.find((c) => c.slug === slug) as CollectionConfig
      expect(collection.hooks?.afterChange, slug).toContain(afterChange)
      expect(collection.hooks?.afterDelete, slug).toContain(afterDelete)
    }
  })

  test('produto publicado: revalida as tags home-showcase e catalog e a home; com disableRevalidate, não', () => {
    reset()
    afterChange(args('published'))
    afterDelete(args('published'))
    expect(calls()).toEqual({
      tag: [
        ['home-showcase', { expire: 0 }],
        ['catalog', { expire: 0 }],
        ['home-showcase', { expire: 0 }],
        ['catalog', { expire: 0 }],
      ],
      path: [['/'], ['/']],
    })
    reset()
    afterChange(args('published', { disableRevalidate: true }))
    afterDelete(args('published', { disableRevalidate: true }))
    expect(calls()).toEqual({ tag: [], path: [] })
  })

  test('despublicar revalida; rascunho novo (a tela "criar" do painel grava ao abrir) não', () => {
    reset()
    afterChange(args('draft', {}, 'published'))
    expect(calls().tag).toEqual([
      ['home-showcase', { expire: 0 }],
      ['catalog', { expire: 0 }],
    ])
    reset()
    // o painel cria o rascunho durante a renderização: lá, revalidar lança erro
    afterChange(args('draft'))
    afterChange(args('draft', {}, 'draft'))
    afterDelete(args('draft'))
    expect(calls()).toEqual({ tag: [], path: [] })
  })

  test('rascunho salvo por cima do publicado (autosave, ?draft=true) não muda a loja: não revalida', () => {
    reset()
    // 1º autosave depois de publicar: o Payload manda o publicado como `previousDoc`
    afterChange(args('draft', {}, 'published', { draft: 'true' }))
    expect(calls()).toEqual({ tag: [], path: [] })
    // publicar pelo painel (sem ?draft=true) segue revalidando
    afterChange(args('published', {}, 'draft'))
    expect(calls().tag).toEqual([
      ['home-showcase', { expire: 0 }],
      ['catalog', { expire: 0 }],
    ])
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
      data: {
        title: `Categoria de teste ${stamp}`,
        slug: `categoria-teste-${stamp}`,
        icon: 'candle',
      },
      context,
    })
    ids.category = category.id
    const orixa = await payload.create({
      collection: 'orixas',
      data: { title: `Oxalá ${stamp}`, slug: `oxala-teste-${stamp}` },
      context,
    })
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
            gallery: [{ image: photo }],
            priceInBRLEnabled: true,
            priceInBRL: 1290,
            _status: 'published',
            ...shippingData(),
            ...data,
          },
          context,
        })
        .then((doc) => doc.id)
    ids.inStock = await product('com-estoque', {
      inventory: 3,
      categories: [category.id],
      orixas: [orixa.id],
    })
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
    const variant = (productId: number, inventory: number, priceInBRL = 990, draft = false) =>
      payload.create({
        collection: 'variants',
        data: {
          product: productId,
          options: [option.id],
          inventory,
          priceInBRLEnabled: true,
          priceInBRL,
          _status: draft ? 'draft' : 'published',
          ...shippingData(),
        },
        draft,
        context,
      })
    const withVariants = { enableVariants: true, variantTypes: [type.id], inventory: 0 }
    ids.withVariants = await product('com-variacao', withVariants)
    await variant(ids.withVariants, 2)
    ids.variantsSoldOut = await product('variacao-esgotada', withVariants)
    await variant(ids.variantsSoldOut, 0)
    // rascunho mais barato e com estoque: nem o preço nem o estoque contam
    await variant(ids.variantsSoldOut, 5, 790, true)

    const order = async (status: string, items: { product: number; quantity: number }[]) => {
      const { id } = await payload.create({
        collection: 'orders',
        data: { amount: 1000, currency: 'BRL', customerEmail: 'teste@exemplo.com.br', items },
        context,
      } as never)
      // Direto no banco: o "devolvido" não se escolhe mais (D-0100).
      await payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: id } },
        data: { status },
      })
    }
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
      categoryIcon: 'candle',
      line: `Oxalá ${stamp}`,
      image: { publicId: `teste/vela-${stamp}`, alt: 'Foto da vela de teste' },
      hasVariants: false,
      inStock: true,
    })
    expect(products.get(ids.soldOut)).toMatchObject({ inStock: false, hasVariants: false })
    expect(products.get(ids.soldOut)).not.toHaveProperty('categoryIcon')
    expect(products.get(ids.soldOut)).not.toHaveProperty('line')
    expect(products.has(ids.draft)).toBe(false)
  })

  test('com variação: tem estoque se alguma variação publicada tem estoque', async () => {
    const { products } = await loadShowcase(payload, new Date())
    expect(products.get(ids.withVariants)).toMatchObject({ hasVariants: true, inStock: true })
    expect(products.get(ids.variantsSoldOut)).toMatchObject({ hasVariants: true, inStock: false })
  })

  test('com variação: "a partir de" é o menor preço das variações publicadas, com ou sem estoque', async () => {
    const { products } = await loadShowcase(payload, new Date())
    // preço base 1290; variação publicada 990 (a esgotada também conta); rascunho 790 não
    expect(products.get(ids.withVariants)?.cents).toBe(990)
    expect(products.get(ids.variantsSoldOut)?.cents).toBe(990)
  })

  test('mudar o estoque de uma variação publicada revalida a vitrine (no banco, pelo hook)', async () => {
    const variant = await payload.find({
      collection: 'variants',
      where: { product: { equals: ids.withVariants } },
      limit: 1,
    })
    const id = variant.docs[0]!.id
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
    await payload.update({ collection: 'variants', id, data: { inventory: 5 } })
    expect(vi.mocked(revalidateTag).mock.calls).toContainEqual(['home-showcase', { expire: 0 }])
    expect(vi.mocked(revalidatePath).mock.calls).toContainEqual(['/'])
    vi.mocked(revalidateTag).mockClear()
    await payload.update({ collection: 'variants', id, data: { inventory: 2 }, context })
    expect(vi.mocked(revalidateTag)).not.toHaveBeenCalled()
  })
})
