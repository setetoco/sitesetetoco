import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload, type Payload } from 'payload'

import type { CatalogData, CatalogItem, FacetKey, Taxonomy } from '@/lib/catalog/types'
import { fromPriceCents, lowestPriceCents } from '@/lib/productPrice'
import type { Product, Variant } from '@/payload-types'

/** Coleção (e campo do produto) de cada filtro. */
const FACETS = {
  linha: 'orixas',
  finalidade: 'purposes',
  material: 'materials',
  categoria: 'categories',
} as const satisfies Record<FacetKey, keyof Product>

const FACET_KEYS = Object.keys(FACETS) as FacetKey[]

const idOf = (value: unknown): number | undefined => {
  const id = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value
  return typeof id === 'number' ? id : undefined
}

type CatalogVariant = Pick<
  Variant,
  'product' | '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL' | 'inventory'
>

/** Os campos do produto que o `select` abaixo pede (o Payload não estreita o tipo pelo `select`). */
type CatalogProduct = Pick<
  Product,
  | 'id'
  | 'title'
  | 'slug'
  | '_status'
  | 'deletedAt'
  | 'priceInBRLEnabled'
  | 'priceInBRL'
  | 'inventory'
  | 'enableVariants'
  | 'gallery'
  | 'createdAt'
  | (typeof FACETS)[FacetKey]
>

/**
 * Lê do banco o catálogo publicado inteiro, de uma vez (filtros, contagens,
 * ordem e páginas saem depois, de funções puras): produtos publicados, fora da
 * lixeira e com preço vendável (`lowestPriceCents`), e as opções de cada filtro
 * na ordem do cadastro. Opção sem slug (linha antiga) não vira filtro.
 */
export async function loadCatalog(payload: Payload): Promise<CatalogData> {
  const taxonomy = (collection: (typeof FACETS)[FacetKey]) =>
    payload.find({
      collection,
      pagination: false,
      depth: 0,
      sort: ['createdAt', 'id'],
      select: { title: true, slug: true },
    })
  const [products, variants, ...taxonomies] = await Promise.all([
    payload.find({
      collection: 'products',
      // Só publicado, como o público lê (o acesso de leitura já é "publicado ou admin"):
      // explícito, para o rascunho nunca entrar mesmo se o acesso mudar.
      where: { _status: { equals: 'published' } },
      draft: false,
      overrideAccess: false,
      pagination: false,
      depth: 1,
      select: {
        title: true,
        slug: true,
        _status: true,
        deletedAt: true,
        priceInBRLEnabled: true,
        priceInBRL: true,
        inventory: true,
        enableVariants: true,
        gallery: true,
        categories: true,
        orixas: true,
        purposes: true,
        materials: true,
        createdAt: true,
      },
      // Só a foto precisa de campos da relação (o `depth: 1` é por ela). Os termos
      // dos filtros vêm das listas (`slugOf`): das outras relações só o `id`
      // (`{}` = nenhum campo além dele), senão o `depth: 1` traria cada
      // categoria, orixá, finalidade e material inteiros.
      populate: {
        media: { alt: true, cloudinaryPublicId: true },
        categories: {},
        orixas: {},
        purposes: {},
        materials: {},
      },
    }),
    payload.find({
      collection: 'variants',
      // com ou sem estoque: o preço de variação esgotada conta no "a partir de"
      where: { _status: { equals: 'published' } },
      draft: false,
      overrideAccess: false,
      pagination: false,
      depth: 0,
      select: {
        product: true,
        _status: true,
        deletedAt: true,
        priceInBRLEnabled: true,
        priceInBRL: true,
        inventory: true,
      },
    }),
    ...FACET_KEYS.map((key) => taxonomy(FACETS[key])),
  ])

  const lists = {} as Record<FacetKey, Taxonomy[]>
  const slugOf = {} as Record<FacetKey, Map<number, string>>
  const categoryTitle = new Map<number, string>()
  FACET_KEYS.forEach((key, index) => {
    const rows = taxonomies[index]!.docs
    if (key === 'categoria') for (const row of rows) categoryTitle.set(row.id, row.title)
    const withSlug = rows.flatMap((row) =>
      row.slug ? [{ id: row.id, slug: row.slug, title: row.title }] : [],
    )
    lists[key] = withSlug.map(({ slug, title }) => ({ slug, title }))
    slugOf[key] = new Map(withSlug.map(({ id, slug }) => [id, slug]))
  })

  const variantsOf = new Map<number, CatalogVariant[]>()
  // variação à venda (publicada, com preço) e com estoque
  const variantInStock = new Set<number>()
  for (const variant of variants.docs) {
    const id = idOf(variant.product)
    if (id === undefined) continue
    const list = variantsOf.get(id) ?? []
    list.push(variant)
    variantsOf.set(id, list)
    if (fromPriceCents(variant) !== null && (variant.inventory ?? 0) > 0) variantInStock.add(id)
  }

  const items: CatalogItem[] = []
  for (const doc of products.docs as CatalogProduct[]) {
    const cents = lowestPriceCents(doc, variantsOf.get(doc.id) ?? [])
    if (cents === null) continue
    const terms = {} as Record<FacetKey, string[]>
    for (const key of FACET_KEYS) {
      terms[key] = (doc[FACETS[key]] ?? []).flatMap((value) => {
        const id = idOf(value)
        const slug = id === undefined ? undefined : slugOf[key].get(id)
        return slug ? [slug] : []
      })
    }
    const firstCategory = idOf(doc.categories?.[0])
    const title = firstCategory === undefined ? undefined : categoryTitle.get(firstCategory)
    const photo = doc.gallery?.[0]?.image
    const hasVariants = doc.enableVariants === true
    items.push({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      cents,
      hasVariants,
      inStock: hasVariants ? variantInStock.has(doc.id) : (doc.inventory ?? 0) > 0,
      createdAt: doc.createdAt,
      ...(title ? { categoryTitle: title } : {}),
      ...(photo && typeof photo === 'object' && photo.cloudinaryPublicId
        ? { image: { publicId: photo.cloudinaryPublicId, alt: photo.alt } }
        : {}),
      terms,
    })
  }
  return { items, lists }
}

const cachedCatalog = unstable_cache(
  async (): Promise<CatalogData> => loadCatalog(await getPayload({ config: configPromise })),
  ['catalog-data'],
  // salvar no painel limpa a tag; a venda baixa o estoque direto no banco (sem hook): em até 1 h
  { tags: ['catalog'], revalidate: 3600 },
)

/** Catálogo publicado, cacheado (tag `catalog`). */
export function getCatalog(): Promise<CatalogData> {
  return cachedCatalog()
}
