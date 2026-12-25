import {
  APIError,
  type CollectionBeforeChangeHook,
  type PayloadRequest,
  type SelectType,
} from 'payload'

import { checkRole } from '@/access/utilities'
import { itemKey, unitsByItem } from '@/lib/cart/itemUnits'
import {
  CART_FULL,
  MAX_STOCK_IDS,
  forSaleUnitCents,
  isValidQuantity,
  type StockKey,
  stockKeyOf,
  totalsByStockKey,
} from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'
import { isComplete, readOptions } from '@/lib/product/variantLabel'
import type { Product, Variant } from '@/payload-types'

const OVER_STOCK = 'Quantidade acima do estoque disponível.'
const UNAVAILABLE = 'Este produto não está disponível.'
const BAD_QUANTITY = 'Quantidade inválida.'

type Line = { product: unknown; variant?: unknown; quantity?: number | null }
type Priced = '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL' | 'inventory'
type StockProduct = Pick<Product, 'id' | Priced | 'enableVariants' | 'variantTypes'>
type StockVariant = Pick<Variant, 'id' | Priced | 'product' | 'options'>

/**
 * Os documentos dos ids pedidos, numa consulta só, na transação do `req`: o publicado e fora da
 * lixeira, como o `findByID` da Local API lia (o que falta fica de fora do mapa).
 */
async function byId<T extends { id: number }>(
  req: PayloadRequest,
  collection: 'products' | 'variants',
  ids: number[],
  select: SelectType,
): Promise<Map<number, T>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const { docs } = await req.payload.find({
    collection,
    where: { id: { in: unique } },
    depth: 0,
    limit: unique.length,
    pagination: false,
    select,
    req,
  })
  return new Map((docs as unknown as T[]).map((doc) => [doc.id, doc]))
}

const priced = {
  _status: true,
  deletedAt: true,
  priceInBRLEnabled: true,
  priceInBRL: true,
} as const

/** A quantidade vazia de uma linha gravada conta zero. */
const withUnits = (lines: readonly Line[]) =>
  lines.map((line) => ({ ...line, quantity: line.quantity ?? 0 }))

/**
 * Estoque conferido quando o cliente mexe no carrinho pela API (`add-item`,
 * quantidade, `POST /api/carts`), só no que **subiu** em relação ao `originalDoc`
 * (diminuir ou remover sempre passa). O par produto + variação que sobe precisa estar à
 * venda, pela regra do pagamento (`forSaleUnitCents`, e a variação com uma opção para cada tipo,
 * `isComplete`): pelo par, porque a variação de um produto não vale em outro. O estoque dele se
 * confere pelo total do item de estoque (variação, senão produto), somando as linhas iguais. Antes
 * disso, toda linha gravada precisa de quantidade inteira, de 1 para cima (`isValidQuantity`), suba
 * ou desça, e linha nova sem produto não entra. No máximo `MAX_STOCK_IDS` produtos diferentes: o
 * carrinho não ganha outro além disso (`CART_FULL`). Recusa com 400 em pt-BR, e o provider do
 * navegador mantém o carrinho como estava.
 *
 * Pula a Local API (seed e scripts: `createLocalReq` grava `payloadAPI 'local'`; os
 * endpoints do plugin repassam o `req` HTTP; a junção do login, src/lib/cart/mergeGuestCart.ts,
 * confere o estoque ela mesma) e o admin. Dois pedidos ao mesmo tempo podem passar os dois: o
 * pagamento confere de novo (`cartCharge`), é a rede de segurança.
 */
export const guardCartStock: CollectionBeforeChangeHook = async ({ data, originalDoc, req }) => {
  if (req.payloadAPI === 'local' || checkRole(['admin'], req.user)) {
    return data
  }
  if (!Array.isArray(data.items)) return data
  const lines = data.items as Line[]
  if (!lines.every((line) => isValidQuantity(line.quantity))) {
    throw new APIError(BAD_QUANTITY, 400)
  }
  const linesBefore = (originalDoc?.items as Line[] | undefined) ?? []
  // Linha sem produto não entra (P-1730): ela pulava a conferência abaixo, e o subtotal mostrava o
  // preço de uma variação fora de venda. A que já está gravada (o produto apagado de vez deixa
  // `null`) não prende o carrinho: as outras linhas ainda mudam.
  const productless = (items: readonly Line[]) => items.filter((line) => !idOf(line.product)).length
  if (productless(lines) > productless(linesBefore)) {
    throw new APIError(UNAVAILABLE, 400)
  }
  const wanted = totalsByStockKey(lines)
  const before = totalsByStockKey(linesBefore)
  // Produto novo além do limite: recusado. O carrinho que já passou (gravado antes do teto) ainda
  // tira e muda quantidade; só não ganha outro produto.
  if (wanted.size > MAX_STOCK_IDS && wanted.size > before.size) {
    throw new APIError(CART_FULL, 400)
  }
  const units = unitsByItem(withUnits(lines))
  const unitsBefore = unitsByItem(withUnits(linesBefore))
  // Uma leitura por coleção (P-2016), só dos pares que subiram.
  const raisedLines = lines.flatMap((line) => {
    const product = idOf(line.product)
    const pair = itemKey(line)
    if (!product || (units.get(pair) ?? 0) <= (unitsBefore.get(pair) ?? 0)) return []
    const variant = idOf(line.variant)
    return [{ key: stockKeyOf({ product, variant }), product, variant }]
  })
  if (raisedLines.length === 0) return data

  // Uma depois da outra: todas usam a conexão da transação do `req`.
  const products = await byId<StockProduct>(
    req,
    'products',
    raisedLines.map((line) => line.product),
    { ...priced, inventory: true, enableVariants: true, variantTypes: true },
  )
  const variants = await byId<StockVariant>(
    req,
    'variants',
    raisedLines.flatMap((line) => line.variant ?? []),
    { ...priced, inventory: true, product: true, options: true },
  )
  const options = await readOptions(req, [...variants.values()])
  const stock = new Map<StockKey, number>()
  for (const { key, product: productID, variant: variantID } of raisedLines) {
    const product = products.get(productID)
    const variant = variantID ? (variants.get(variantID) ?? null) : null
    if (
      !product ||
      forSaleUnitCents(product, { id: variantID, doc: variant }) === null ||
      (variant && !isComplete(product, variant, options))
    ) {
      throw new APIError(UNAVAILABLE, 400)
    }
    stock.set(key, (variant ?? product).inventory ?? 0)
  }

  for (const [key, inventory] of stock) {
    if ((wanted.get(key) ?? 0) > inventory) throw new APIError(OVER_STOCK, 400)
  }
  return data
}
