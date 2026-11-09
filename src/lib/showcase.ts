import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload, type Payload } from 'payload'

import type { StoreImageData } from '@/components/store/StoreImage'
import { TIME_ZONE } from '@/lib/locale'
import { fromPriceCents, lowestPriceCents } from '@/lib/productPrice'
import type { Product, Variant } from '@/payload-types'

/**
 * Vitrine da home (spec, Comportamentos 3): com vendas de `minDistinctProducts`
 * produtos diferentes nos últimos `windowDays` dias, os mais vendidos; abaixo
 * disso, um sorteio do dia (chamar sorteio de "mais vendidos" seria número inventado).
 */
export const BEST_SELLERS = { minDistinctProducts: 8, windowDays: 30, limit: 8 } as const

/** Âncora do bloco na home: o botão do hero aponta para ela. */
export const SHOWCASE_ID = 'mais-vendidos'

/** Pedido pago: em processamento (pago, a separar) ou concluído. */
const PAID_STATUSES = ['processing', 'completed']

/** Mais vendidos de verdade ou sorteio do dia. */
export type ShowcaseMode = 'bestSellers' | 'picked'

export type ShowcaseProduct = {
  id: number
  slug: string
  title: string
  /** "A partir de" em centavos (`lowestPriceCents`: com variação, o menor preço delas). */
  cents: number
  /** 1ª categoria do produto. */
  category?: string
  /** 1ª foto da galeria (já no Cloudinary). */
  image?: StoreImageData
  hasVariants: boolean
  /** Sem variação: estoque > 0. Com variação: alguma variação à venda com estoque > 0. */
  inStock: boolean
}

/** A vitrine pronta: o modo e os produtos, na ordem de exibição. */
export type Showcase = { mode: ShowcaseMode; products: ShowcaseProduct[] }

/** Dia (`yyyy-MM-dd`) no fuso da loja: o sorteio troca à meia-noite de São Paulo. */
export function saoPauloDayKey(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

/** Número pseudoaleatório repetível (mulberry32) semeado pelo texto (FNV-1a). */
function seededRandom(seed: string): () => number {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Escolhe a vitrine: `bestSellers` por quantidade (desempate pelo menor id) se
 * houver vendas de produtos suficientes; senão, embaralha os candidatos com a
 * semente do dia (mesmo dia, mesma lista, qualquer que seja a ordem de entrada).
 */
export function pickShowcase({
  sales,
  candidates,
  dayKey,
}: {
  sales: Map<number, number>
  candidates: number[]
  dayKey: string
}): { mode: ShowcaseMode; ids: number[] } {
  if (sales.size >= BEST_SELLERS.minDistinctProducts) {
    const ids = [...sales]
      .sort(([idA, qtyA], [idB, qtyB]) => qtyB - qtyA || idA - idB)
      .slice(0, BEST_SELLERS.limit)
      .map(([id]) => id)
    return { mode: 'bestSellers', ids }
  }
  const random = seededRandom(dayKey)
  const ids = [...new Set(candidates)].sort((a, b) => a - b)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
  }
  return { mode: 'picked', ids: ids.slice(0, BEST_SELLERS.limit) }
}

const idOf = (value: unknown): number | undefined => {
  const id = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value
  return typeof id === 'number' ? id : undefined
}

type ShowcaseVariant = Pick<
  Variant,
  'product' | '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL' | 'inventory'
>

function toShowcaseProduct(
  product: Product,
  variants: ShowcaseVariant[],
  variantInStock: Set<number>,
): ShowcaseProduct | null {
  const cents = lowestPriceCents(product, variants)
  if (cents === null) return null
  const photo = product.gallery?.[0]?.image
  const category = product.categories?.find((c) => typeof c === 'object')
  const hasVariants = product.enableVariants === true
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    cents,
    ...(category && typeof category === 'object' ? { category: category.title } : {}),
    ...(photo && typeof photo === 'object' && photo.cloudinaryPublicId
      ? { image: { publicId: photo.cloudinaryPublicId, alt: photo.alt } }
      : {}),
    hasVariants,
    inStock: hasVariants ? variantInStock.has(product.id) : (product.inventory ?? 0) > 0,
  }
}

/**
 * Lê do banco o que a vitrine precisa: vendas pagas dos últimos `windowDays`
 * dias (soma das quantidades por produto) e os produtos publicados com preço.
 * Venda de produto que saiu da loja (rascunho, apagado, sem preço) não conta.
 */
export async function loadShowcase(
  payload: Payload,
  now: Date,
): Promise<{ sales: Map<number, number>; products: Map<number, ShowcaseProduct> }> {
  const since = new Date(now.getTime() - BEST_SELLERS.windowDays * 24 * 60 * 60 * 1000)
  const [orders, products, variants] = await Promise.all([
    payload.find({
      collection: 'orders',
      where: {
        and: [
          { status: { in: PAID_STATUSES } },
          { createdAt: { greater_than_equal: since.toISOString() } },
        ],
      },
      pagination: false,
      depth: 0,
      select: { items: true },
    }),
    payload.find({
      collection: 'products',
      where: { _status: { equals: 'published' } },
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
      },
      populate: {
        media: { alt: true, cloudinaryPublicId: true },
        categories: { title: true },
      },
    }),
    payload.find({
      collection: 'variants',
      // com ou sem estoque: o preço de variação esgotada conta no "a partir de"
      where: { _status: { equals: 'published' } },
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
  ])

  const variantsOf = new Map<number, ShowcaseVariant[]>()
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
  const shown = new Map<number, ShowcaseProduct>()
  for (const doc of products.docs) {
    const item = toShowcaseProduct(doc as Product, variantsOf.get(doc.id) ?? [], variantInStock)
    if (item) shown.set(item.id, item)
  }

  const sales = new Map<number, number>()
  for (const order of orders.docs) {
    for (const item of order.items ?? []) {
      const id = idOf(item.product)
      if (id === undefined || !shown.has(id)) continue
      sales.set(id, (sales.get(id) ?? 0) + item.quantity)
    }
  }
  return { sales, products: shown }
}

/**
 * Monta a vitrine (pura): no sorteio só entra produto com estoque; nos mais
 * vendidos, esgotado aparece (como "Esgotado"). Venda sem produto no catálogo fica de fora.
 */
export function buildShowcase({
  sales,
  products,
  dayKey,
}: {
  sales: Map<number, number>
  products: Map<number, ShowcaseProduct>
  dayKey: string
}): Showcase {
  const candidates = [...products.values()].filter((p) => p.inStock).map((p) => p.id)
  const { mode, ids } = pickShowcase({ sales, candidates, dayKey })
  return { mode, products: ids.flatMap((id) => products.get(id) ?? []) }
}

const cachedShowcase = unstable_cache(
  async (dayKey: string): Promise<Showcase> => {
    const payload = await getPayload({ config: configPromise })
    const { sales, products } = await loadShowcase(payload, new Date())
    return buildShowcase({ sales, products, dayKey })
  },
  ['home-showcase'],
  // o dia entra na chave: o sorteio troca à meia-noite; vendas e estoque, em até 1 h
  { tags: ['home-showcase'], revalidate: 3600 },
)

/** Vitrine da home, cacheada (tag `home-showcase`). */
export function getShowcase(): Promise<Showcase> {
  return cachedShowcase(saoPauloDayKey(new Date()))
}
