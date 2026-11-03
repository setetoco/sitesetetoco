import { formatBRL } from '@/lib/locale'
import { cn } from '@/utilities/cn'

/** Valores em centavos, como o plugin de e-commerce guarda. */
type Amount =
  | { cents: number; minCents?: never; maxCents?: never }
  | { cents?: never; minCents: number; maxCents: number }

type Props = Amount & {
  as?: 'span' | 'p'
  className?: string
}

/** Único componente de preço: R$ em números tabulares; faixa quando mínimo ≠ máximo. */
export function Price({ cents, minCents, maxCents, as: Tag = 'span', className }: Props) {
  const text =
    typeof cents === 'number'
      ? formatBRL(cents)
      : minCents === maxCents
        ? formatBRL(minCents)
        : `${formatBRL(minCents)} – ${formatBRL(maxCents)}`
  return <Tag className={cn('tnum', className)}>{text}</Tag>
}
