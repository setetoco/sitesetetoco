import type { PaymentError } from '../amount'
import type { PaymentResponse } from '../client'

/** A resposta do pagamento iniciado (criado no MP), com ou sem o QR, a recusa ou o desafio. */
export const STARTED = 'Pagamento iniciado.'

/**
 * O erro esperado como dado (`{ error: true, status, message, code?, details? }`, em PT-BR): o
 * endpoint do plugin trocaria qualquer exceção por uma mensagem genérica em inglês.
 */
export function paymentErrorResponse({ status, message, code, details }: PaymentError) {
  return {
    error: true,
    status,
    message,
    ...(code ? { code } : {}),
    ...(details ? { details } : {}),
  }
}

/**
 * O desafio do 3DS da resposta (D-0039): a URL só vem com a order à espera dele, e só se for uma
 * página do Mercado Pago (`fromOrder`). À espera do desafio sem essa página, `{}` (a tela não
 * espera por ele, P-1190), e `noPage` avisa.
 */
export const challengeOf = (
  created: PaymentResponse,
  noPage: () => void,
): { url: string } | Record<string, never> | undefined => {
  if (created.challenge_url) return { url: created.challenge_url }
  if (created.status_detail !== 'pending_challenge') return undefined
  noPage()
  return {}
}
