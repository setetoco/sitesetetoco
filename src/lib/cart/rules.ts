import { idOf } from '@/lib/product/stock'
import { fromPriceCents } from '@/lib/productPrice'

/** Os campos de produto ou variação que preço e estoque do carrinho usam. */
export type Priced = {
  _status?: 'draft' | 'published' | null
  deletedAt?: string | null
  inventory?: number | null
  priceInBRLEnabled?: boolean | null
  priceInBRL?: number | null
}

/** Item de estoque de uma linha do carrinho: a variação, se houver; senão o produto. */
export type StockKey = `products:${number}` | `variants:${number}`

export const stockKeyOf = (item: { product: number; variant?: number }): StockKey =>
  item.variant ? `variants:${item.variant}` : `products:${item.product}`

/**
 * Unidades pedidas por item de estoque: linhas iguais somam (o mesmo item em duas
 * linhas conta duas vezes no estoque); linha sem produto válido fica de fora.
 */
export function totalsByStockKey(
  items: { product?: unknown; variant?: unknown; quantity?: number | null }[],
): Map<StockKey, number> {
  const totals = new Map<StockKey, number>()
  for (const item of items) {
    const product = idOf(item.product)
    if (!product) continue
    const key = stockKeyOf({ product, variant: idOf(item.variant) })
    totals.set(key, (totals.get(key) ?? 0) + (item.quantity ?? 0))
  }
  return totals
}

/**
 * Quantidade que uma linha do carrinho pode ter: inteira, de 1 para cima. O
 * campo do plugin só tem `min: 1` (1,5 passaria, e daria centavo quebrado). A
 * regra única do guard do carrinho, das linhas da loja e do pagamento.
 */
export const isValidQuantity = (quantity: unknown): quantity is number =>
  typeof quantity === 'number' && Number.isInteger(quantity) && quantity >= 1

/** A variação de uma linha do carrinho: o id que a linha pede e o que o banco tem para ele. */
type LineVariant = {
  /** Id que a linha pede; `undefined` = a linha não pede variação. */
  id: number | undefined
  /** A variação desse id lida do banco; `null` = não pedida ou não achada (apagada, na lixeira). */
  doc: (Priced & { product: unknown }) | null
}

/**
 * Preço unitário vendável do item (centavos), ou null: o produto precisa estar à
 * venda (`fromPriceCents`), mesmo com variações; com variações, o preço é o da
 * variação escolhida, que precisa estar à venda e ser deste produto. Variação em
 * produto sem variações, ou produto com variações sem variação: null.
 *
 * Variação pedida (`variant.id`) e não achada (`variant.doc` null): null, nunca o
 * preço do produto sozinho. Por isso o id pedido vem junto: só o `doc` null não
 * distingue "não pediu" de "pediu e não existe mais".
 */
export function forSaleUnitCents(
  product: Priced & { id: number; enableVariants?: boolean | null },
  variant: LineVariant,
): number | null {
  if (variant.id && !variant.doc) return null
  const productCents = fromPriceCents(product)
  if (productCents === null) return null
  if (!product.enableVariants) return variant.doc ? null : productCents
  if (!variant.doc || idOf(variant.doc.product) !== product.id) return null
  return fromPriceCents(variant.doc)
}

/**
 * Estoque atual por id pedido (`GET /carrinho/estoque`): o do publicado e fora
 * da lixeira; 0 para rascunho, lixeira ou id que não existe, e para a variação
 * de um produto que saiu de venda.
 */
export type StockSnapshot = { produtos: Record<string, number>; variacoes: Record<string, number> }

/** No máximo tantos ids por pedido à rota de estoque (produtos + variações). */
export const MAX_STOCK_IDS = 50

/**
 * No máximo tantos produtos diferentes (itens de estoque, `stockKeyOf`) no carrinho:
 * o frete e o estoque do carrinho pedem todos de uma vez às rotas, que aceitam até
 * `MAX_STOCK_IDS`. Conferido no servidor (`guardCartStock`) e antes, no navegador.
 */
export const MAX_CART_PRODUCTS = MAX_STOCK_IDS

/** Texto do dono (09/12/2026) para quem tenta pôr o produto além do limite. */
export const CART_FULL = `Seu carrinho já tem ${MAX_CART_PRODUCTS} produtos diferentes, o máximo permitido.`

/** O maior id do banco: a regra mora em `src/lib/dbId.ts`. */
export { MAX_DB_ID } from '@/lib/dbId'
