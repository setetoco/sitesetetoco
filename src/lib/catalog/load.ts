import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload, type Payload } from 'payload'

import type { IconName } from '@/components/ui/icon'
import type { CatalogData, CatalogItem, FacetKey, Taxonomy } from '@/lib/catalog/types'
import { categoryIcon } from '@/lib/categoryIcons'
import {
  findPublishedVariants,
  groupVariantsByProduct,
  idOf,
  productInStock,
} from '@/lib/product/stock'
import { offeredVariants } from '@/lib/product/variantLabel'
import { lowestPriceCents } from '@/lib/productPrice'
import type { Product } from '@/payload-types'

/** Coleção (e campo do produto) de cada filtro. */
const FACETS = {
  linha: 'orixas',
  finalidade: 'purposes',
  material: 'materials',
  categoria: 'categories',
} as const satisfies Record<FacetKey, keyof Product>

const FACET_KEYS = Object.keys(FACETS) as FacetKey[]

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
  | 'variantTypes'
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
      // a categoria leva também o desenho (o substituto da foto no card)
      select:
        collection === 'categories'
          ? { title: true, slug: true, icon: true }
          : { title: true, slug: true },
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
        variantTypes: true,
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
        variantTypes: {},
        categories: {},
        orixas: {},
        purposes: {},
        materials: {},
      },
    }),
    findPublishedVariants(payload),
    ...FACET_KEYS.map((key) => taxonomy(FACETS[key])),
  ])

  const lists = {} as Record<FacetKey, Taxonomy[]>
  const slugOf = {} as Record<FacetKey, Map<number, string>>
  const categoryOf = new Map<number, { title: string; icon: IconName }>()
  const orixaTitle = new Map<number, string>()
  FACET_KEYS.forEach((key, index) => {
    const rows = taxonomies[index]!.docs
    // `in`, não cast: se o campo `icon` sair da categoria, o tsc reprova aqui
    if (key === 'categoria')
      for (const row of rows)
        categoryOf.set(row.id, {
          title: row.title,
          icon: categoryIcon('icon' in row ? row.icon : undefined),
        })
    if (key === 'linha') for (const row of rows) orixaTitle.set(row.id, row.title)
    const withSlug = rows.flatMap((row) =>
      row.slug ? [{ id: row.id, slug: row.slug, title: row.title }] : [],
    )
    lists[key] = withSlug.map(({ slug, title }) => ({ slug, title }))
    slugOf[key] = new Map(withSlug.map(({ id, slug }) => [id, slug]))
  })

  const variantsOf = groupVariantsByProduct(variants)

  const items: CatalogItem[] = []
  for (const doc of products.docs as CatalogProduct[]) {
    const offered = offeredVariants(doc, variantsOf.get(doc.id) ?? [])
    const cents = lowestPriceCents(doc, offered)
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
    const category = firstCategory === undefined ? undefined : categoryOf.get(firstCategory)
    const firstOrixa = idOf(doc.orixas?.[0])
    const line = firstOrixa === undefined ? undefined : orixaTitle.get(firstOrixa)
    const photo = doc.gallery?.[0]?.image
    items.push({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      cents,
      hasVariants: doc.enableVariants === true,
      inStock: productInStock(doc, offered),
      createdAt: doc.createdAt,
      ...(category ? { categoryTitle: category.title, categoryIcon: category.icon } : {}),
      ...(line ? { line } : {}),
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
  // limpam a tag: salvar no painel e a venda, depois de gravar (`revalidateStock` em
  // src/lib/stock/stockWrite.ts); 1 h é só o teto
  { tags: ['catalog'], revalidate: 3600 },
)

/** Catálogo publicado, cacheado (tag `catalog`). */
export function getCatalog(): Promise<CatalogData> {
  return cachedCatalog()
}
