import type { CheckoutDelivery } from '@/lib/checkout/contract'

/** "  São   PAULO " → "sao paulo": sem acento, sem caixa e sem espaços extras. */
const comparable = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')

/**
 * O endereço digitado bate com o CEP (spec do checkout, Servidor 9): a UF e a
 * cidade iguais às do ViaCEP, sem acento, caixa nem espaços extras; a etiqueta
 * dos Correios sairia errada se não. `null` (ViaCEP fora ou CEP novo que ele
 * não conhece) → aceita o que o cliente digitou.
 */
export function addressMatchesCep(
  local: { cidade: string; uf: string } | null,
  delivery: Pick<CheckoutDelivery, 'city' | 'state'>,
): boolean {
  if (!local) return true
  return (
    comparable(local.uf) === comparable(delivery.state) &&
    comparable(local.cidade) === comparable(delivery.city)
  )
}
