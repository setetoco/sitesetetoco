import type { Payload } from 'payload'

import { fromPriceCents } from '@/lib/productPrice'
import type { Product, Variant } from '@/payload-types'

/** Os campos da variação que preço e estoque usam (o `select` de `findPublishedVariants`). */
export type StockVariant = Pick<
  Variant,
  'product' | '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL' | 'inventory'
>

/**
 * Id de uma relação do Payload (número, texto numérico ou o documento com ele):
 * inteiro maior que zero, senão undefined. O único da loja (pagamento, carrinho,
 * catálogo).
 */
export const idOf = (value: unknown): number | undefined => {
  const raw = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value
  const id = typeof raw === 'string' ? Number(raw) : raw
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : undefined
}

/** Estoque que dá para vender: maior que zero (vazio conta como zero). */
export const hasStock = (inventory: number | null | undefined): boolean => (inventory ?? 0) > 0

/** Variação à venda (`fromPriceCents`: publicada, fora da lixeira, com preço) e com estoque > 0. */
export function isVariantInStock(variant: StockVariant): boolean {
  return fromPriceCents(variant) !== null && hasStock(variant.inventory)
}

/**
 * Produto com estoque (cartões da home e do catálogo): com variações, ao menos
 * uma com estoque (`withVariantInStock` = o `inStock` de `groupVariantsByProduct`);
 * sem variações, o estoque do próprio produto.
 */
export function productInStock(
  product: Pick<Product, 'id' | 'enableVariants' | 'inventory'>,
  withVariantInStock: ReadonlySet<number>,
): boolean {
  return product.enableVariants === true
    ? withVariantInStock.has(product.id)
    : hasStock(product.inventory)
}

/**
 * Variações por produto (na ordem recebida; sem produto ficam de fora) e os
 * produtos com ao menos uma variação com estoque (`isVariantInStock`).
 */
export function groupVariantsByProduct<V extends StockVariant>(
  variants: V[],
): { byProduct: Map<number, V[]>; inStock: Set<number> } {
  const byProduct = new Map<number, V[]>()
  const inStock = new Set<number>()
  for (const variant of variants) {
    const id = idOf(variant.product)
    if (id === undefined) continue
    const list = byProduct.get(id) ?? []
    list.push(variant)
    byProduct.set(id, list)
    if (isVariantInStock(variant)) inStock.add(id)
  }
  return { byProduct, inStock }
}

/**
 * Todas as variações publicadas, como o público lê (`draft: false`,
 * `overrideAccess: false` explícitos: o rascunho nunca entra, mesmo se o acesso
 * mudar), com ou sem estoque: o preço de variação esgotada conta no "a partir de".
 */
export async function findPublishedVariants(payload: Payload): Promise<StockVariant[]> {
  const { docs } = await payload.find({
    collection: 'variants',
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
  })
  return docs
}
