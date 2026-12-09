import { APIError, type CollectionBeforeChangeHook } from 'payload'

import { checkRole } from '@/access/utilities'
import {
  CART_FULL,
  forSaleUnitCents,
  MAX_CART_PRODUCTS,
  isValidQuantity,
  type StockKey,
  stockKeyOf,
  totalsByStockKey,
} from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'

declare module 'payload' {
  interface RequestContext {
    /** Junção de carrinhos do login (`refuseMergeWithPayment.ts`): o estoque não é conferido. */
    cartMerge?: boolean
  }
}

const OVER_STOCK = 'Quantidade acima do estoque disponível.'
const UNAVAILABLE = 'Este produto não está disponível.'
const BAD_QUANTITY = 'Quantidade inválida.'

type Line = { product: unknown; variant?: unknown; quantity?: number | null }

const priced = {
  _status: true,
  deletedAt: true,
  priceInBRLEnabled: true,
  priceInBRL: true,
} as const

/**
 * Estoque conferido quando o cliente mexe no carrinho pela API (`add-item`,
 * quantidade, `POST /api/carts`): por item de estoque (variação, senão produto),
 * somando as linhas iguais, só os itens cujo total **subiu** em relação ao
 * `originalDoc` (diminuir ou remover sempre passa). O item que sobe precisa estar à
 * venda, pela regra do pagamento (`forSaleUnitCents`). Antes disso, toda linha
 * gravada precisa de quantidade inteira, de 1 para cima (`isValidQuantity`), suba ou
 * desça. No máximo `MAX_CART_PRODUCTS` produtos diferentes: o carrinho não ganha outro
 * além disso (`CART_FULL`). Recusa com 400 em pt-BR, e o provider do navegador mantém o carrinho como
 * estava.
 *
 * Pula a Local API (seed e scripts: `createLocalReq` grava `payloadAPI 'local'`; os
 * endpoints do plugin repassam o `req` HTTP), o admin e a junção do login
 * (`context.cartMerge`). Dois pedidos ao mesmo tempo podem passar os dois: o
 * pagamento confere de novo (`cartCharge`), é a rede de segurança.
 */
export const guardCartStock: CollectionBeforeChangeHook = async ({
  context,
  data,
  originalDoc,
  req,
}) => {
  if (req.payloadAPI === 'local' || checkRole(['admin'], req.user) || context.cartMerge) {
    return data
  }
  if (!Array.isArray(data.items)) return data
  const lines = data.items as Line[]
  if (!lines.every((line) => isValidQuantity(line.quantity))) {
    throw new APIError(BAD_QUANTITY, 400)
  }
  const wanted = totalsByStockKey(lines)
  const before = totalsByStockKey((originalDoc?.items as Line[] | undefined) ?? [])
  // Produto novo além do limite: recusado. O carrinho que já passou (junção do login) ainda
  // tira e muda quantidade; só não ganha outro produto.
  if (wanted.size > MAX_CART_PRODUCTS && wanted.size > before.size) {
    throw new APIError(CART_FULL, 400)
  }
  const raised = new Set(
    [...wanted].filter(([key, total]) => total > (before.get(key) ?? 0)).map(([key]) => key),
  )
  if (raised.size === 0) return data

  const stock = new Map<StockKey, number>()
  for (const line of lines) {
    const productID = idOf(line.product)
    if (!productID) continue
    const variantID = idOf(line.variant)
    const key = stockKeyOf({ product: productID, variant: variantID })
    if (!raised.has(key)) continue
    const product = await req.payload.findByID({
      collection: 'products',
      id: productID,
      depth: 0,
      select: { ...priced, inventory: true, enableVariants: true },
      req,
      disableErrors: true,
    })
    const variant = variantID
      ? await req.payload.findByID({
          collection: 'variants',
          id: variantID,
          depth: 0,
          select: { ...priced, inventory: true, product: true },
          req,
          disableErrors: true,
        })
      : null
    if (!product || forSaleUnitCents(product, { id: variantID, doc: variant }) === null) {
      throw new APIError(UNAVAILABLE, 400)
    }
    stock.set(key, (variant ?? product).inventory ?? 0)
  }

  for (const key of raised) {
    if ((stock.get(key) ?? 0) < (wanted.get(key) ?? 0)) throw new APIError(OVER_STOCK, 400)
  }
  return data
}
