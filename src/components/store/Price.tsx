import { formatBRL } from '@/lib/locale'
import { installmentPlan, PAYMENT, pixPrice } from '@/lib/payment'
import { cn } from '@/utilities/cn'

/** Valores em centavos, como o plugin de e-commerce guarda. */
type Amount =
  | { cents: number; minCents?: never; maxCents?: never; variant?: Variant }
  | { cents?: never; minCents: number; maxCents: number; variant?: 'default' }

/**
 * default: o preço · pix: com o desconto do Pix e o % · pixShort: "R$ … no Pix"
 * (card; o % fica na página do produto) · pixTotal: o Pix do pedido já calculado
 * (orderTotals: desconto só nos produtos, frete cheio), mostrado sem recalcular ·
 * installments: "ou 3x de … sem juros no cartão (total …)".
 * Pix e parcelas vêm de src/lib/payment.ts (a mesma regra do checkout).
 */
type Variant = 'default' | 'pix' | 'pixShort' | 'pixTotal' | 'installments'

type Props = Amount & {
  as?: 'span' | 'p'
  className?: string
}

function label({ cents, minCents, maxCents, variant = 'default' }: Amount): string | null {
  if (typeof cents !== 'number') {
    return minCents === maxCents
      ? formatBRL(minCents)
      : `${formatBRL(minCents)} – ${formatBRL(maxCents)}`
  }
  if (variant === 'pix') {
    return `${formatBRL(pixPrice(cents))} no Pix (${PAYMENT.pixDiscountPercent}% de desconto)`
  }
  if (variant === 'pixShort') return `${formatBRL(pixPrice(cents))} no Pix`
  if (variant === 'pixTotal') {
    // Espaço sem quebra: na quebra da linha, "produtos)" nunca sobra sozinho.
    return `${formatBRL(cents)} no Pix (${PAYMENT.pixDiscountPercent}% de desconto nos\u00a0produtos)`
  }
  if (variant === 'installments') {
    const plan = installmentPlan(cents)
    // O total junto da parcela, sempre (Decreto 5.903/2006, P-1146): sem juros, é o próprio preço.
    return plan
      ? `ou ${plan.count}x de ${formatBRL(plan.installmentCents)} sem juros no cartão (total ${formatBRL(cents)})`
      : null
  }
  return formatBRL(cents)
}

/** Único componente de preço: R$ em números tabulares; faixa quando mínimo ≠ máximo. */
export function Price({ as: Tag = 'span', className, ...amount }: Props) {
  const text = label(amount as Amount)
  if (text === null) return null
  return <Tag className={cn('tnum', className)}>{text}</Tag>
}
