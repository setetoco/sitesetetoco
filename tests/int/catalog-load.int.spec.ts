import { revalidateTag } from 'next/cache'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { getCatalog, loadCatalog } from '@/lib/catalog/load'
import type { CatalogData, CatalogItem, FacetKey } from '@/lib/catalog/types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 7, tarefa 6: o catálogo publicado lido uma vez do banco (produtos,
 * variações, categorias, Orixás, finalidades, materiais) e cacheado com a tag
 * `catalog`; salvar no painel o que ele mostra revalida a tag. O banco de teste
 * é compartilhado: as asserções olham só as linhas criadas aqui.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let media: number | undefined
const ids = {} as Record<
  | 'inStock'
  | 'soldOut'
  | 'draft'
  | 'deleted'
  | 'noPrice'
  | 'oneVariantInStock'
  | 'variantsSoldOut'
  | 'category'
  | 'orixaFirst'
  | 'orixaSecond'
  | 'orixaNoSlug'
  | 'purpose'
  | 'material',
  number
>
const slugs = {
  category: `categoria-load-${stamp}`,
  // criado primeiro, mas depois no alfabeto: a lista segue o cadastro, não o nome
  orixaFirst: `zulu-load-${stamp}`,
  orixaSecond: `alfa-load-${stamp}`,
  purpose: `protecao-load-${stamp}`,
  material: `cristal-load-${stamp}`,
}

let catalog: CatalogData
const item = (id: number): CatalogItem | undefined => catalog.items.find((i) => i.id === id)
const mine = (key: FacetKey) =>
  catalog.lists[key].filter((t) => Object.values(slugs).includes(t.slug))

beforeAll(async () => {
  payload = await getPayload({ config })
  const create = (
    collection: 'categories' | 'orixas' | 'purposes' | 'materials',
    title: string,
    slug: string,
  ) => payload.create({ collection, data: { title, slug }, context }).then((doc) => doc.id)
  ids.category = await payload
    .create({
      collection: 'categories',
      data: { title: `Categoria load ${stamp}`, slug: slugs.category, icon: 'beads' },
      context,
    })
    .then((doc) => doc.id)
  ids.orixaFirst = await create('orixas', `Zulu load ${stamp}`, slugs.orixaFirst)
  ids.orixaSecond = await create('orixas', `Alfa load ${stamp}`, slugs.orixaSecond)
  ids.purpose = await create('purposes', `Proteção load ${stamp}`, slugs.purpose)
  ids.material = await create('materials', `Cristal load ${stamp}`, slugs.material)
  // linha antiga, de antes do slug (a coluna aceita nulo): nunca vira filtro
  const now = new Date().toISOString()
  const noSlug = await payload.db.create({
    collection: 'orixas',
    data: { title: `Sem slug load ${stamp}`, createdAt: now, updatedAt: now },
  })
  ids.orixaNoSlug = noSlug.id as number

  const photo = await fakeMedia(payload, 'Foto do catálogo de teste')
  media = photo
  await payload.db.updateOne({
    collection: 'media',
    id: photo,
    data: { cloudinaryPublicId: `teste/catalogo-${stamp}` },
  })

  const product = (slug: string, data: Record<string, unknown>) =>
    payload
      .create({
        collection: 'products',
        data: {
          title: `Produto ${slug}`,
          slug: `${slug}-load-${stamp}`,
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          priceInBRL: 1290,
          inventory: 3,
          _status: 'published',
          ...shippingData(),
          ...data,
        },
        context,
      })
      .then((doc) => doc.id)

  ids.inStock = await product('com-estoque', {
    categories: [ids.category],
    orixas: [ids.orixaSecond, ids.orixaFirst, ids.orixaNoSlug],
    purposes: [ids.purpose],
    materials: [ids.material],
  })
  ids.soldOut = await product('esgotado', { inventory: 0 })
  ids.draft = await product('rascunho', { _status: 'draft' })
  ids.deleted = await product('apagado', {})
  // na lixeira do painel (o produto tem `trash`)
  await payload.update({
    collection: 'products',
    id: ids.deleted,
    data: { deletedAt: new Date().toISOString() },
    context,
  })
  ids.noPrice = await product('sem-preco', {})
  // o painel não publica sem preço: só uma linha antiga chega assim ao banco
  await payload.db.updateOne({
    collection: 'products',
    id: ids.noPrice,
    data: { priceInBRLEnabled: false },
  })

  const type = await payload.create({
    collection: 'variantTypes',
    data: { name: `tamanho-load-${stamp}`, label: 'Tamanho' },
    context,
  })
  // uma opção por variação: duas variações do mesmo produto não repetem a combinação
  const options = await Promise.all(
    ['p', 'm', 'g'].map((value) =>
      payload.create({
        collection: 'variantOptions',
        data: { variantType: type.id, label: value.toUpperCase(), value },
        context,
      }),
    ),
  )
  const variant = (productId: number, size: number, inventory: number, draft = false) =>
    payload.create({
      collection: 'variants',
      data: {
        product: productId,
        options: [options[size]!.id],
        inventory,
        priceInBRLEnabled: true,
        priceInBRL: 990,
        _status: draft ? 'draft' : 'published',
        ...shippingData(),
      },
      draft,
      context,
    })
  const withVariants = { enableVariants: true, variantTypes: [type.id], inventory: 0 }
  ids.oneVariantInStock = await product('uma-variacao-com-estoque', withVariants)
  await variant(ids.oneVariantInStock, 0, 0)
  await variant(ids.oneVariantInStock, 1, 2)
  ids.variantsSoldOut = await product('variacoes-esgotadas', withVariants)
  await variant(ids.variantsSoldOut, 0, 0)
  await variant(ids.variantsSoldOut, 1, 0)
  // rascunho com estoque: não está à venda, não conta
  await variant(ids.variantsSoldOut, 2, 5, true)

  catalog = await loadCatalog(payload)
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

describe('loadCatalog: só o que está à venda', () => {
  test('rascunho, apagado e produto sem preço não entram', () => {
    expect(item(ids.draft)).toBeUndefined()
    expect(item(ids.deleted)).toBeUndefined()
    expect(item(ids.noPrice)).toBeUndefined()
  })

  test('produto publicado: dados do cartão e os slugs de cada filtro', () => {
    const found = item(ids.inStock)
    expect(found).toEqual({
      id: ids.inStock,
      slug: `com-estoque-load-${stamp}`,
      title: 'Produto com-estoque',
      cents: 1290,
      hasVariants: false,
      inStock: true,
      createdAt: expect.any(String),
      categoryTitle: `Categoria load ${stamp}`,
      // o desenho da categoria, para o substituto quando falta foto
      categoryIcon: 'beads',
      // a 1ª linha (Orixá) do produto, na ordem dele: "GUIAS · OXALÁ" no card
      line: `Alfa load ${stamp}`,
      image: { publicId: `teste/catalogo-${stamp}`, alt: 'Foto do catálogo de teste' },
      terms: {
        // o Orixá sem slug não vira filtro
        linha: expect.arrayContaining([slugs.orixaFirst, slugs.orixaSecond]),
        finalidade: [slugs.purpose],
        material: [slugs.material],
        categoria: [slugs.category],
      },
    })
    expect(found?.terms.linha).toHaveLength(2)
    expect(Number.isNaN(Date.parse(found!.createdAt))).toBe(false)
  })

  test('sem variação: esgotado é estoque 0', () => {
    expect(item(ids.soldOut)).toMatchObject({ hasVariants: false, inStock: false, cents: 1290 })
    // sem categoria e sem Orixá: nem desenho de categoria nem linha (fica a caixa neutra)
    expect(item(ids.soldOut)).not.toHaveProperty('categoryIcon')
    expect(item(ids.soldOut)).not.toHaveProperty('line')
    expect(item(ids.soldOut)?.terms).toEqual({
      linha: [],
      finalidade: [],
      material: [],
      categoria: [],
    })
  })

  test('com variação: basta uma variação publicada com estoque', () => {
    expect(item(ids.oneVariantInStock)).toMatchObject({
      hasVariants: true,
      inStock: true,
      cents: 990,
    })
  })

  test('com variação: todas sem estoque (rascunho não conta) → esgotado', () => {
    expect(item(ids.variantsSoldOut)).toMatchObject({ hasVariants: true, inStock: false })
  })
})

describe('loadCatalog: listas dos filtros', () => {
  test('na ordem do cadastro, com slug e nome', () => {
    expect(mine('linha')).toEqual([
      { slug: slugs.orixaFirst, title: `Zulu load ${stamp}` },
      { slug: slugs.orixaSecond, title: `Alfa load ${stamp}` },
    ])
    expect(mine('finalidade')).toEqual([{ slug: slugs.purpose, title: `Proteção load ${stamp}` }])
    expect(mine('material')).toEqual([{ slug: slugs.material, title: `Cristal load ${stamp}` }])
    expect(mine('categoria')).toEqual([{ slug: slugs.category, title: `Categoria load ${stamp}` }])
  })

  test('linha sem slug nunca entra', () => {
    for (const list of Object.values(catalog.lists)) {
      expect(list.every((t) => typeof t.slug === 'string' && t.slug !== '')).toBe(true)
    }
    expect(catalog.lists.linha.some((t) => t.title === `Sem slug load ${stamp}`)).toBe(false)
  })

  test('getCatalog devolve a mesma leitura (o cache é o unstable_cache, simulado aqui)', async () => {
    const cached = await getCatalog()
    expect(cached.items.find((i) => i.id === ids.inStock)).toEqual(item(ids.inStock))
  })
})

describe('salvar no painel revalida a tag catalog', () => {
  const catalogCalls = () =>
    vi.mocked(revalidateTag).mock.calls.filter(([tag]) => tag === 'catalog')

  test('produto publicado sim; rascunho não', async () => {
    vi.mocked(revalidateTag).mockClear()
    await payload.create({
      collection: 'products',
      draft: true,
      data: { title: 'Rascunho revalida', _status: 'draft' } as never,
    })
    expect(catalogCalls()).toEqual([])
    await payload.create({
      collection: 'products',
      data: {
        title: 'Publicado revalida',
        slug: `publicado-revalida-${stamp}`,
        gallery: [{ image: media! }],
        priceInBRLEnabled: true,
        priceInBRL: 1290,
        inventory: 1,
        _status: 'published',
        ...shippingData(),
      },
    })
    expect(catalogCalls()).toEqual([['catalog', { expire: 0 }]])
  })

  test.each([
    ['categories', 'Categoria'],
    ['orixas', 'Orixá'],
    ['purposes', 'Finalidade'],
    ['materials', 'Material'],
  ] as const)('%s: criar, editar e apagar revalidam', async (collection, title) => {
    vi.mocked(revalidateTag).mockClear()
    const doc = await payload.create({
      collection,
      data: { title: `${title} revalida ${stamp}`, slug: `${collection}-revalida-${stamp}` },
    })
    await payload.update({ collection, id: doc.id, data: { title: `${title} nova ${stamp}` } })
    await payload.delete({ collection, id: doc.id })
    expect(catalogCalls()).toEqual([
      ['catalog', { expire: 0 }],
      ['catalog', { expire: 0 }],
      ['catalog', { expire: 0 }],
    ])
  })

  test('com context.disableRevalidate, não revalida', async () => {
    vi.mocked(revalidateTag).mockClear()
    const doc = await payload.create({
      collection: 'purposes',
      data: { title: `Quieta load ${stamp}`, slug: `quieta-load-${stamp}` },
      context,
    })
    await payload.delete({ collection: 'purposes', id: doc.id, context })
    expect(catalogCalls()).toEqual([])
  })
})
