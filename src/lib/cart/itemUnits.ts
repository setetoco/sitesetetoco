import { idOf } from '@/lib/product/stock'

/** Uma linha de carrinho ou do retrato de uma cobrança: produto, variação e quantidade. */
type ItemLine = { product?: unknown; variant?: unknown; quantity: number }

/** Produto e variação de uma linha: a mesma chave no carrinho e no retrato da tentativa. */
export const itemKey = (line: Omit<ItemLine, 'quantity'>): string =>
  `${idOf(line.product) ?? ''}:${idOf(line.variant) ?? ''}`

/** As unidades por produto e variação, somadas (duas linhas do mesmo item contam juntas). */
export function unitsByItem(lines: readonly ItemLine[]): Map<string, number> {
  const units = new Map<string, number>()
  for (const line of lines)
    units.set(itemKey(line), (units.get(itemKey(line)) ?? 0) + line.quantity)
  return units
}
