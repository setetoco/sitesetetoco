import type { Product, Variant } from '@/payload-types'

/**
 * Preço vendável em centavos, de um produto ou de uma variação: publicado, não
 * apagado, com preço ativo, inteiro e maior que zero (a regra de
 * src/fields/price.ts). Sem preço vendável, null. O "a partir de" mostrado na
 * loja é o `lowestPriceCents` (com variações, o menor preço delas).
 */
export function fromPriceCents(
  product: Pick<Product, '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL'>,
): number | null {
  if (product._status !== 'published' || product.deletedAt || !product.priceInBRLEnabled) {
    return null
  }
  const price = product.priceInBRL
  return typeof price === 'number' && Number.isInteger(price) && price > 0 ? price : null
}

/**
 * "A partir de" da loja inteira (vitrine e cartões da home, catálogo), em
 * centavos: produto rascunho ou apagado, null; sem variações,
 * `fromPriceCents(product)`; com variações, o menor preço vendável entre as que a
 * página oferece (`offeredVariants`; o estoque não conta) e, sem nenhuma vendável, o do produto. Um produto nunca
 * mostra dois preços; o valor cobrado sai da variação escolhida
 * (src/payments/mercadopago/amount.ts).
 */
export function lowestPriceCents(
  product: Parameters<typeof fromPriceCents>[0] & Pick<Product, 'enableVariants'>,
  variants: Pick<Variant, '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL'>[],
): number | null {
  // produto fora da loja (rascunho ou apagado) não tem preço, nem pela variação
  if (product._status !== 'published' || product.deletedAt) return null
  if (product.enableVariants !== true) return fromPriceCents(product)
  const prices = variants.flatMap((variant) => fromPriceCents(variant) ?? [])
  return prices.length > 0 ? Math.min(...prices) : fromPriceCents(product)
}
