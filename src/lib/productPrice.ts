import type { Product } from '@/payload-types'

/**
 * "A partir de" da vitrine, em centavos: o preço base de um produto publicado
 * com preço ativo, inteiro e maior que zero (a regra de src/fields/price.ts).
 * Com variações, continua o preço base; a variação vale só na venda
 * (src/payments/mercadopago/amount.ts). Sem preço vendável, null.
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
