import { BR_STATES, type UfCode } from '@/lib/brStates'
import { stateOfCep } from '@/lib/checkout/cepState'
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
    comparable(local.uf) === comparable(delivery.state) && sameCity(local.cidade, delivery.city)
  )
}

/**
 * A cidade digitada é a do CEP, sem acento, caixa nem pontuação. A que fica vazia sem a
 * pontuação não bate com nada, nem com outra vazia.
 */
export function sameCity(cidade: string, typed: string): boolean {
  const city = comparable(typed)
  return city !== '' && comparable(cidade) === city
}

/** "do estado de São Paulo", "do estado do Rio de Janeiro", "do estado da Bahia", "do Distrito Federal". */
const WITH_DO = new Set<UfCode>([
  'AC',
  'AP',
  'AM',
  'CE',
  'ES',
  'MA',
  'PA',
  'PR',
  'PI',
  'RJ',
  'RN',
  'RS',
  'TO',
])
const WITH_DA = new Set<UfCode>(['BA', 'PB'])
function ofState(uf: UfCode): string {
  const name = BR_STATES.find((state) => state.uf === uf)?.name ?? uf
  if (uf === 'DF') return `do ${name}`
  return `do estado ${WITH_DO.has(uf) ? 'do' : WITH_DA.has(uf) ? 'da' : 'de'} ${name}`
}

/** O que não bate com o CEP: o campo a corrigir e a frase, com a cidade ou o estado do CEP. */
export type CepMismatch = { field: 'city' | 'state'; message: string }

/**
 * A conferência do endereço com o CEP, a mesma na Entrega e no Pagamento:
 * - com a cidade do ViaCEP (`local`): a cidade e a UF têm de ser as dele (`addressMatchesCep`);
 * - sem ela (ViaCEP fora, ou CEP que ele não conhece): só a UF, pela faixa do CEP. A cidade
 *   segue a que a cliente digitou, e o CEP fora da tabela é aceito.
 * `null` = nada a corrigir.
 */
export function cepMismatch(
  local: { cidade: string; uf: string } | null,
  delivery: Pick<CheckoutDelivery, 'postalCode' | 'city' | 'state'>,
): CepMismatch | null {
  if (local) {
    if (addressMatchesCep(local, delivery)) return null
    return {
      field: sameCity(local.cidade, delivery.city) ? 'state' : 'city',
      message: `Este CEP é de ${local.cidade} — ${local.uf}. Corrija a cidade e o estado, ou troque o CEP.`,
    }
  }
  const uf = stateOfCep(delivery.postalCode)
  if (uf === null || uf === delivery.state) return null
  return {
    field: 'state',
    message: `Este CEP é ${ofState(uf)} (${uf}). Corrija o estado ou troque o CEP.`,
  }
}
