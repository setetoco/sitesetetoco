import { ORDER_CODE_PATTERN } from '@/lib/orderCode'
import type { Order } from '@/payload-types'

/**
 * Como a cliente chama o pedido, na tela e no endereço (`/orders/<ref>`): o código curto
 * (decisão 7 da parte 5). Pedido anterior ao código (só nos bancos de dev): o id, como texto.
 */
export const orderRefOf = (order: Pick<Order, 'id' | 'code'>): string =>
  order.code ?? String(order.id)

/** Maior id do Postgres (`integer`): acima disso a consulta daria erro do banco, não 404. */
const MAX_ID = 2_147_483_647

/**
 * Lê o `ref` do endereço: o código (maiúsculas ou minúsculas) ou, para pedido sem código, o id.
 * Fora disso, `null` (a tela dá 404 sem ir ao banco).
 */
export function parseOrderRef(ref: string): { code: string } | { id: number } | null {
  const text = ref.trim()
  const code = text.toUpperCase()
  if (ORDER_CODE_PATTERN.test(code)) return { code }
  if (/^[1-9]\d{0,9}$/.test(text)) {
    const id = Number(text)
    return id <= MAX_ID ? { id } : null
  }
  return null
}
