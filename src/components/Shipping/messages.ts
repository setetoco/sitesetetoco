import { formatBrValue } from '@/components/store/BrField'
import type { QuoteBody } from '@/lib/shipping/contract'

import type { QuoteError } from './useShippingQuoteFor'

/** Erros do CEP (o cliente corrige o número): ficam no campo, com `aria-invalid`. */
export const CEP_ERRORS: Partial<Record<QuoteError, string>> = {
  cep: 'Informe um CEP válido (8 números).',
  naoEncontrado: 'CEP não encontrado. Confira os números.',
}
/** "Agora não": rota, rede ou resposta fora do contrato. */
export const UNAVAILABLE = 'Não foi possível calcular o frete agora. Tente de novo em instantes.'
/** A cotação voltou sem nenhuma opção. */
export const NO_DELIVERY = 'Não entregamos neste CEP pelos Correios.'

/** "Santo André/SP" (do ViaCEP) ou, sem ele, o CEP com máscara. */
export const placeOf = (body: QuoteBody, cep: string) =>
  body.local ? `${body.local.cidade}/${body.local.uf}` : formatBrValue('cep', cep)
