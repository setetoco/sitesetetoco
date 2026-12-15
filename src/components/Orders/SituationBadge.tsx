import { Badge } from '@/components/store/Badge'
import type { SituationKey } from '@/lib/order/situation'

/**
 * O tom de cada situação. O texto sempre vai junto (a cor nunca carrega o estado sozinha):
 * aprovado e concluído em verde; o que espera a loja ou a cliente em amarelo; o resto neutro.
 */
const TONE: Record<SituationKey, 'success' | 'warning' | 'neutral'> = {
  paid: 'success',
  completed: 'success',
  inReview: 'warning',
  withdrawalRequested: 'warning',
  partiallyRefunded: 'warning',
  chargedBack: 'warning',
  refunded: 'neutral',
  cancelled: 'neutral',
}

/** A situação do pedido, já resolvida no servidor (`orderSituation`). */
export function SituationBadge({ situation }: { situation: { key: SituationKey; label: string } }) {
  return <Badge tone={TONE[situation.key]}>{situation.label}</Badge>
}
