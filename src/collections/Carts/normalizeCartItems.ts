import { APIError, type CollectionBeforeValidateHook } from 'payload'

import { CART_FULL, isValidQuantity, MAX_STOCK_IDS } from '@/lib/cart/rules'
import { parseDbId } from '@/lib/dbId'

type Line = { product?: unknown; variant?: unknown; quantity?: unknown; [key: string]: unknown }

/** O id como número: o do banco, o texto só de dígitos (`"12"`) ou o objeto com `id`. */
const asId = (value: unknown): unknown => {
  if (value && typeof value === 'object' && 'id' in value) return asId(value.id)
  if (typeof value === 'string') return parseDbId(value) ?? value
  return value
}

/**
 * As linhas de um carrinho como o banco as guarda: id do produto e da variação em número, e uma
 * linha só por produto e variação (as quantidades somam; a 1ª linha fica com o id dela). O id que
 * chega como texto (`"12"`) não casava com o `12` do banco no `add-item` do plugin, e cada pedido
 * abria uma linha nova do mesmo produto (P-1134). Linha com quantidade que não vale não soma com
 * nada: segue como está, para o `guardCartStock` a recusar.
 */
export function normalizeLines(items: unknown[]): unknown[] {
  const lines: unknown[] = []
  const byKey = new Map<string, Line>()
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') {
      lines.push(raw)
      continue
    }
    const line: Line = { ...(raw as Line) }
    if ('product' in line) line.product = asId(line.product)
    if ('variant' in line) line.variant = asId(line.variant) ?? null
    const valid =
      typeof line.product === 'number' &&
      (line.variant === undefined || line.variant === null || typeof line.variant === 'number') &&
      isValidQuantity(line.quantity)
    if (!valid) {
      lines.push(line)
      continue
    }
    const key = `${line.product}:${line.variant ?? ''}`
    const same = byKey.get(key)
    if (same) {
      same.quantity = (same.quantity as number) + (line.quantity as number)
      continue
    }
    byKey.set(key, line)
    lines.push(line)
  }
  return lines
}

/**
 * Toda gravação do carrinho (a REST, as 4 rotas de item do plugin, a junção do login e o servidor)
 * sai com as linhas normalizadas (`normalizeLines`). E a que vem de fora tem no máximo
 * `MAX_STOCK_IDS` linhas, conferidas antes de qualquer consulta a produto ou variação (a validação
 * das relações, o estoque e o subtotal vêm depois): sem o teto, 1.000 linhas passavam e cada uma
 * custava 1 a 2 consultas (P-1134). O carrinho que já passou do teto (gravado pelo servidor) ainda
 * tira e muda quantidade; só não cresce. A junção do login (Local API) tem o teto dela, que só
 * conta produto que entra (src/lib/cart/mergeGuestCart.ts).
 */
export const normalizeCartItems: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  if (!data || !Array.isArray(data.items)) return data
  const items = normalizeLines(data.items)
  data.items = items
  const before = Array.isArray(originalDoc?.items) ? originalDoc.items.length : 0
  if (req.payloadAPI !== 'local' && items.length > MAX_STOCK_IDS && items.length > before) {
    throw new APIError(CART_FULL, 400, null, true)
  }
  return data
}
