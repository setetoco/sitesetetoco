import type { CheckoutDelivery } from '@/lib/checkout/contract'

/**
 * "  São   PAULO " → "sao paulo"; "d’Oeste" e "d'Oeste" → "d oeste"; "Embu-Guaçu" → "embu
 * guacu": sem acento, sem caixa, e tudo o que não é letra nem número vira um espaço só.
 */
const comparable = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/**
 * O endereço digitado bate com o CEP (spec do checkout, Servidor 9): a UF e a
 * cidade iguais às do ViaCEP, sem acento, caixa, pontuação nem espaços extras; a etiqueta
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
