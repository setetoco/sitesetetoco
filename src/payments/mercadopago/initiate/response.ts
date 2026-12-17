import type { PaymentError } from '../amount'
import type { PaymentResponse } from '../client'

/** A resposta do pagamento iniciado (criado no MP), com ou sem o QR, a recusa ou o desafio. */
export const STARTED = 'Pagamento iniciado.'

/**
 * Erro com resposta 4xx do MP (`status` numérico): o pedido foi recusado e nada foi
 * cobrado lá (o 402 é o cartão recusado cuja order o gateway não conseguiu ler). Fora da
 * regra: 409, 423 e 424, que vêm quando a repetição automática (mesma chave de
 * idempotência) encontra um pagamento já criado ou a chave travada; nesses casos o
 * pagamento pode existir. Erro com outro `status` (0, que o SDK dá à falha de rede e ao
 * tempo esgotado; 5xx) ou sem `status`: alguma chamada ficou sem resposta definitiva
 * (mesmo que a última tenha sido recusada: client.ts), e o pagamento também pode existir.
 * Nos dois casos a tentativa fica `pending` no banco: é essa linha que diz, a qualquer instância
 * da loja, que não se pode cobrar de novo sem antes conferir no MP.
 */
const MAYBE_CREATED = new Set([409, 423, 424])
export function mercadoPagoRejected(error: unknown): boolean {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 && status < 500 && !MAYBE_CREATED.has(status)
}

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
