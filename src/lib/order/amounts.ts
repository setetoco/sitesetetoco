import { saoPauloDayKey } from '@/lib/locale'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type { Order } from '@/payload-types'

/** Uma linha do pedido como foi gravada na compra (o retrato: nome, variação, preço de tabela). */
export type OrderLine = {
  title: string
  /** "Cor: Branca · Tamanho: Grande"; sem variação, ausente. */
  variante?: string
  quantity: number
  unitCents: number
}

/** Os valores do pedido, em centavos, tirados só do que a compra gravou. */
export type OrderAmounts = {
  itens: OrderLine[]
  /** Soma dos itens ao preço de tabela (sem o desconto do Pix). */
  itensCents: number
  /** O frete do pedido, cheio. */
  freteCents: number
  /** Itens + frete − o valor pago (o desconto do Pix; 0 no cartão). Nunca abaixo de 0. */
  descontoCents: number
  /** O valor pago. */
  totalCents: number
  /** O valor pago passa dos itens mais o frete (o desconto ficou 0): quem chama registra no log. */
  overpaid: boolean
}

type AmountsInput = Pick<Order, 'items' | 'shipping' | 'amount'>

/**
 * Valores do pedido pelo retrato da compra, numa regra só para a Confirmação e para Meus pedidos
 * (P-1117). O item guarda o preço de tabela; o desconto do Pix é o que falta dos itens + frete
 * para o valor pago (o do Pix só nos produtos: `orderTotals`).
 *
 * - `missing`: sem frete gravado ou sem valor pago (pedido anterior ao checkout novo);
 * - `badItems`: sem itens, ou com item sem o título ou o preço gravados (a tela mostraria lista
 *   vazia, nome vazio ou R$ 0,00).
 */
export function orderAmountsOf(
  order: AmountsInput,
): { ok: true; value: OrderAmounts } | { ok: false; reason: 'missing' | 'badItems' } {
  const { shipping, amount } = order
  if (shipping?.cents == null || amount == null) return { ok: false, reason: 'missing' }
  const lines = order.items ?? []
  if (lines.length === 0 || lines.some((i) => !i.title?.trim() || i.unitPrice == null)) {
    return { ok: false, reason: 'badItems' }
  }
  const itens = lines.map((i) => ({
    title: i.title!,
    ...(i.variantTitle?.trim() ? { variante: i.variantTitle.trim() } : {}),
    quantity: i.quantity,
    unitCents: i.unitPrice!,
  }))
  const itensCents = itens.reduce((sum, i) => sum + i.unitCents * i.quantity, 0)
  const descontoCents = itensCents + shipping.cents - amount
  return {
    ok: true,
    value: {
      itens,
      itensCents,
      freteCents: shipping.cents,
      descontoCents: Math.max(0, descontoCents),
      totalCents: amount,
      overpaid: descontoCents < 0,
    },
  }
}

/** O prazo gravado e o "chega até" (`YYYY-MM-DD`, dia de São Paulo: data do pedido + o prazo máximo em dias úteis). */
export type OrderDelivery = { prazoMin: number; prazoMax: number; chegaAte: string }

/** O prazo do pedido, pela regra da cotação; sem o prazo gravado, `null`. */
export function orderDeliveryOf(
  order: Pick<Order, 'shipping' | 'createdAt'>,
): OrderDelivery | null {
  const { shipping } = order
  if (shipping?.minDays == null || shipping.maxDays == null) return null
  return {
    prazoMin: shipping.minDays,
    prazoMax: shipping.maxDays,
    chegaAte: saoPauloDayKey(addBusinessDays(new Date(order.createdAt), shipping.maxDays)),
  }
}
