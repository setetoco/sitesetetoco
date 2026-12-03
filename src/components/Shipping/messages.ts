import { formatBrValue } from '@/components/store/BrField'
import type { QuoteBody } from '@/lib/shipping/contract'

import type { QuoteError } from './useShippingQuoteFor'

/** Erros do CEP (o cliente corrige o número): ficam no campo, com `aria-invalid`. */
export const CEP_ERRORS: Partial<Record<QuoteError, string>> = {
  cep: 'Informe um CEP válido (8 números).',
  naoEncontrado: 'CEP não encontrado. Confira os números.',
}
// "Agora não" e "não entregamos" ficam em `src/lib/shipping/messages.ts` (o servidor também usa).

/** "Santo André/SP" (do ViaCEP) ou, sem ele, o CEP com máscara. */
export const placeOf = (body: QuoteBody, cep: string) =>
  body.local ? `${body.local.cidade}/${body.local.uf}` : formatBrValue('cep', cep)
