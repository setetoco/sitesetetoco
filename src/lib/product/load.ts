import configPromise from '@payload-config'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { unstable_cache } from 'next/cache'
import { getPayload, type Payload, type Where } from 'payload'

import { categoryIcon } from '@/lib/categoryIcons'
import { slugifyPt } from '@/lib/slug'
import { idOf } from '@/lib/product/stock'
import type {
  DimensionsCm,
  GalleryPhoto,
  PageVariant,
  ProductPageData,
  VariantGroup,
} from '@/lib/product/types'
import { hasEveryOption } from '@/lib/product/variantLabel'
import { fromPriceCents, lowestPriceCents } from '@/lib/productPrice'
import type { Product, Variant, VariantOption } from '@/payload-types'

/** Texto do cadastro sem espaços nas pontas; vazio ou só espaços vira null. */
const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

/** Medida do cadastro: número maior que zero, senão null (0 ou vazio = não informado). */
const measure = (value: unknown): number | null =>
  typeof value === 'number' && value > 0 ? value : null

/** Altura × largura × comprimento (do produto ou da variação), só com as três medidas. */
function dimensions(
  doc: Pick<Product | Variant, 'height' | 'width' | 'length'>,
): DimensionsCm | null {
  const [height, width, length] = [doc.height, doc.width, doc.length].map(measure)
  return height != null && width != null && length != null ? { height, width, length } : null
}

const firstCategory = (categories: Product['categories']): ProductPageData['category'] => {
  const first = categories?.[0]
  return typeof first === 'object'
    ? { title: first.title, slug: first.slug, icon: categoryIcon(first.icon) }
    : null
}

/** Imagem do SEO, só com endereço e tamanho (o Open Graph pede os dois). */
const metaImage = (
  image: NonNullable<Product['meta']>['image'],
): ProductPageData['meta']['image'] =>
  typeof image === 'object' &&
  image !== null &&
  image.url &&
  typeof image.width === 'number' &&
  typeof image.height === 'number'
    ? { url: image.url, width: image.width, height: image.height, alt: image.alt }
    : null

/**
 * Lê do banco a página de produto pelo slug: o produto (só os campos que a
 * página usa), **todas** as suas variações publicadas (consulta própria, nunca
 * o join de 10 do produto) e as opções que elas usam. `null` = 404 da loja: slug
 * inexistente, apagado e, fora do modo rascunho, rascunho ou sem preço vendável
 * (`lowestPriceCents`). No modo rascunho (pré-visualização do painel) lê a
 * última versão, com acesso de admin, mesmo sem preço vendável.
 */
export async function loadProductPage(
  payload: Payload,
  slug: string,
  { draft }: { draft: boolean },
): Promise<ProductPageData | null> {
  const where: Where = draft
    ? { slug: { equals: slug } }
    : { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] }
  const { docs } = await payload.find({
    collection: 'products',
    where,
    // Fora do rascunho, como o público lê (explícito: o rascunho nunca entra, mesmo se o acesso mudar).
    draft,
    overrideAccess: draft,
    limit: 1,
    pagination: false,
    // `depth: 1` só pelas relações abaixo, cada uma com os campos que a página usa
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
      sku: true,
      gallery: true,
      categories: true,
      materials: true,
      weight: true,
      height: true,
      width: true,
      length: true,
      origin: true,
      safetyNotice: true,
      description: true,
      usageCare: true,
      meta: true,
    },
    populate: {
      // `url` sai do plugin do Cloudinary (id público + tipo do arquivo, com `filename`)
      media: {
        alt: true,
        cloudinaryPublicId: true,
        filename: true,
        mimeType: true,
        url: true,
        width: true,
        height: true,
      },
      categories: { title: true, slug: true, icon: true },
      materials: { title: true },
      variantTypes: { label: true },
      // a opção da foto: só o id (`{}` = nenhum campo além dele)
      variantOptions: {},
    },
  })
  const doc = docs[0]
  if (!doc) return null

  const hasVariants = doc.enableVariants === true
  const { docs: variantDocs } = hasVariants
    ? await payload.find({
        collection: 'variants',
        where: { and: [{ product: { equals: doc.id } }, { _status: { equals: 'published' } }] },
        draft: false,
        overrideAccess: false,
        pagination: false,
        depth: 0,
        sort: ['createdAt', 'id'],
        select: {
          options: true,
          inventory: true,
          sku: true,
          weight: true,
          height: true,
          width: true,
          length: true,
          _status: true,
          deletedAt: true,
          priceInBRLEnabled: true,
          priceInBRL: true,
        },
      })
    : { docs: [] }

  // No modo rascunho, o preço que o produto teria publicado (sem nenhum, 0).
  const lowest = lowestPriceCents(draft ? { ...doc, _status: 'published' } : doc, variantDocs)
  if (lowest === null && !draft) return null

  const options = await readOptions(payload, variantDocs.flatMap(optionIdsOf))
  // A que ficou sem a opção de um tipo sai da página (`hasEveryOption`).
  const complete = variantDocs.filter((variant) => {
    const own = new Set(optionIdsOf(variant))
    return hasEveryOption(
      doc,
      options.filter((option) => own.has(option.id)),
    )
  })
  const variants: PageVariant[] = complete.map((variant) => ({
    id: variant.id,
    optionIds: optionIdsOf(variant),
    cents: fromPriceCents(variant),
    inventory: variant.inventory ?? 0,
    sku: textOrNull(variant.sku),
    weightGrams: measure(variant.weight),
    dimensionsCm: dimensions(variant),
  }))

  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    isDraft: draft,
    cents: lowest ?? 0,
    hasVariants,
    inventory: doc.inventory ?? 0,
    sku: textOrNull(doc.sku),
    groups: variantGroups(doc.variantTypes ?? [], options, variants),
    variants,
    gallery: (doc.gallery ?? []).flatMap((row): GalleryPhoto[] =>
      typeof row.image === 'object' && row.image.cloudinaryPublicId
        ? [
            {
              image: { publicId: row.image.cloudinaryPublicId, alt: row.image.alt },
              optionId: idOf(row.variantOption) ?? null,
            },
          ]
        : [],
    ),
    category: firstCategory(doc.categories),
    materials: (doc.materials ?? []).flatMap((material) =>
      typeof material === 'object' ? [material.title] : [],
    ),
    weightGrams: measure(doc.weight),
    dimensionsCm: dimensions(doc),
    origin: textOrNull(doc.origin),
    safetyNotice: textOrNull(doc.safetyNotice),
    description: (doc.description ?? null) as SerializedEditorState | null,
    usageCare: (doc.usageCare ?? null) as SerializedEditorState | null,
    meta: {
      title: textOrNull(doc.meta?.title),
      description: textOrNull(doc.meta?.description),
      image: metaImage(doc.meta?.image),
    },
  }
}

const optionIdsOf = (variant: Pick<Variant, 'options'>): number[] =>
  (variant.options ?? []).flatMap((option) => idOf(option) ?? [])

type ReadOption = Pick<VariantOption, 'id' | 'label' | 'value' | 'variantType'>

/** As opções fora da lixeira, na ordem do cadastro (a do painel, arrastável). */
async function readOptions(payload: Payload, ids: number[]): Promise<ReadOption[]> {
  if (ids.length === 0) return []
  const { docs } = await payload.find({
    collection: 'variantOptions',
    where: { id: { in: [...new Set(ids)] } },
    overrideAccess: false,
    pagination: false,
    depth: 0,
    sort: ['_variantOptions_options_order', 'id'],
    select: { label: true, value: true, variantType: true },
  })
  return docs
}

/**
 * Um grupo por tipo de variação, na ordem do produto, com as opções usadas por
 * alguma variação publicada, na ordem do cadastro (a do painel, arrastável).
 * Tipo sem opção usada fica de fora.
 */
function variantGroups(
  types: NonNullable<Product['variantTypes']>,
  options: ReadOption[],
  variants: PageVariant[],
): VariantGroup[] {
  const used = new Set(variants.flatMap((variant) => variant.optionIds))
  return types.flatMap((type): VariantGroup[] => {
    if (typeof type !== 'object') return []
    const { id, label } = type
    const choices = options
      .filter((option) => used.has(option.id) && idOf(option.variantType) === id)
      .map((option) => ({ id: option.id, label: option.label, slug: slugifyPt(option.value) }))
    return choices.length > 0 ? [{ typeId: id, label, options: choices }] : []
  })
}

const cachedProductPage = unstable_cache(
  async (slug: string): Promise<ProductPageData | null> =>
    loadProductPage(await getPayload({ config: configPromise }), slug, { draft: false }),
  ['product-page'],
  // Limpam a tag ao salvar ou apagar no painel: produto e variação (publicados), tipo e opção de
  // variação, categoria, orixá, finalidade, material, a foto (troca ou exclusão; `Media.ts`) e as
  // configurações do catálogo. Todos expiram na hora (`revalidateStoreTag`, src/lib/cacheTags.ts).
  // A venda também, depois de gravar (`revalidateStock`, src/lib/stock/stockWrite.ts); 1 h é só o teto.
  { tags: ['catalog'], revalidate: 3600 },
)

/**
 * Os slugs dos produtos publicados, numa entrada só de cache (mesma tag e prazo da página). O
 * slug vem da URL: sem esta conferência, cada slug inventado viraria uma entrada no cache da
 * página (achado F10 do Claude Security).
 */
const cachedPublishedSlugs = unstable_cache(
  async (): Promise<string[]> => {
    const { docs } = await (
      await getPayload({ config: configPromise })
    ).find({
      collection: 'products',
      where: { _status: { equals: 'published' } },
      draft: false,
      overrideAccess: false,
      pagination: false,
      depth: 0,
      select: { slug: true },
    })
    return docs.flatMap((doc) => (doc.slug ? [doc.slug] : []))
  },
  ['product-slugs'],
  { tags: ['catalog'], revalidate: 3600 },
)

/**
 * O slug está publicado? Leitura sem cache, para o que a lista não tem: ela pode estar velha
 * (produto criado por script ou seed, que não limpa o cache). Consulta pelo índice do slug.
 */
async function isPublishedSlug(slug: string): Promise<boolean> {
  const { docs } = await (
    await getPayload({ config: configPromise })
  ).find({
    collection: 'products',
    where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    draft: false,
    overrideAccess: false,
    limit: 1,
    pagination: false,
    depth: 0,
    select: {},
  })
  return docs.length > 0
}

/**
 * Página de produto pública, cacheada por slug (tag `catalog`); slug não publicado → `null`.
 * Só slug publicado ganha entrada no cache: o da lista na hora, o de fora dela depois de uma
 * leitura sem cache.
 */
export async function getProductPage(slug: string): Promise<ProductPageData | null> {
  const listed = (await cachedPublishedSlugs()).includes(slug)
  if (!listed && !(await isPublishedSlug(slug))) return null
  return cachedProductPage(slug)
}
