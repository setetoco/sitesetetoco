import { formatBrValue } from '@/components/store/BrField'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import type { QuoteBody } from '@/lib/shipping/contract'
import { UNAVAILABLE } from '@/lib/shipping/messages'

import type { QuoteError, ShippingQuoteView } from './useShippingQuoteFor'

/** Erros do CEP (o cliente corrige o número): ficam no campo, com `aria-invalid`. */
export const CEP_ERRORS: Partial<Record<QuoteError, string>> = {
  cep: 'Informe um CEP válido (8 números).',
  naoEncontrado: 'CEP não encontrado. Confira os números.',
}
// "Agora não" e "não entregamos" ficam em `src/lib/shipping/messages.ts` (o servidor também usa).

/** A opção escolhida saiu da cotação que ainda traz opções (o carrinho diz ao leitor; a Entrega mostra). */
export const CHOOSE_AGAIN = 'Escolha uma opção de entrega.'

/** "Agora não": a frase do limite quando a rota respondeu 429; senão, a de tentar de novo. */
export const unavailableOf = (view: ShippingQuoteView) =>
  view.status === 'error' && view.limited ? TOO_MANY_REQUESTS : UNAVAILABLE

/** "Santo André/SP" (do ViaCEP) ou, sem ele, o CEP com máscara. */
export const placeOf = (body: QuoteBody, cep: string) =>
  body.local ? `${body.local.cidade}/${body.local.uf}` : formatBrValue('cep', cep)
