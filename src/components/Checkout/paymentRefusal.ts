import type { InitiateOutcome } from './api'

/** O texto do servidor para o Turnstile recusado (spec, Servidor 2): o mesmo sem token. */
export const ROBOT = 'Não conseguimos confirmar que você não é um robô. Tente de novo.'
/** A verificação nem carregou (bloqueador, firewall, sem conexão): o que o cliente pode fazer. */
export const BLOCKED =
  'Não conseguimos carregar a verificação de segurança. Confira a internet, desative o bloqueador de anúncios para este site e tente de novo.'
/** O texto genérico do cliente do pagamento (`api.ts`). */
export const GENERIC = 'Não foi possível iniciar o pagamento. Tente de novo.'

/**
 * O que a tela faz com a recusa do `initiate` (o Pix e o Cartão leem a mesma; o efeito de
 * cada caso fica no painel):
 * - `confirm`: o frete (`shipping`) ou o total dos produtos (`products`) mudou para `cents`;
 *   a tela mostra o valor novo e pede "Confirmar" antes de cobrar;
 * - `delivery`: o frete sumiu ou o CEP não serve: volta à Entrega com o erro no CEP;
 * - `cart`: os itens (estoque, preço) ou o carrinho já comprado (409 sem código); o
 *   painel lê o carrinho de novo, e o comprado sai do navegador (`usePurchasedCartExit`);
 * - `wait`: o pagamento anterior está sendo confirmado (`confirmando`);
 * - `ongoing`: a tentativa anterior ainda sem resposta (`em_andamento`);
 * - `retry`: o resto (Turnstile, frete fora, 503, sem conexão).
 * Em `wait` e `ongoing`, `reference` é a tentativa em curso que o servidor indicou (a tela
 * espera por ela), quando ele a mandou.
 */
export type PaymentRefusal =
  | { action: 'confirm'; changed: 'shipping' | 'products'; cents: number; message: string }
  | { action: 'delivery' | 'cart' | 'retry'; message: string }
  | { action: 'wait' | 'ongoing'; message: string; reference?: string }

/** Os centavos do `details` do 409: inteiro de 0 para cima, ou `null`. */
const centsOf = (details: Record<string, unknown> | undefined): number | null => {
  const cents = details?.cents
  return typeof cents === 'number' && Number.isSafeInteger(cents) && cents >= 0 ? cents : null
}

/** A referência da tentativa em curso no `details`: texto não vazio, ou nada. */
const referenceOf = (details: Record<string, unknown> | undefined): { reference?: string } => {
  const reference = details?.reference
  return typeof reference === 'string' && reference !== '' ? { reference } : {}
}

export function paymentRefusal({
  status,
  code,
  message,
  details,
}: Extract<InitiateOutcome, { ok: false }>): PaymentRefusal {
  const cents = centsOf(details)
  if ((code === 'frete_mudou' || code === 'total_mudou') && cents !== null) {
    return {
      action: 'confirm',
      changed: code === 'frete_mudou' ? 'shipping' : 'products',
      cents,
      message,
    }
  }
  if (code === 'frete_indisponivel' || code === 'endereco_cep')
    return { action: 'delivery', message }
  if (code === 'itens' || (status === 409 && !code)) return { action: 'cart', message }
  if (code === 'confirmando') return { action: 'wait', message, ...referenceOf(details) }
  if (code === 'em_andamento') return { action: 'ongoing', message, ...referenceOf(details) }
  return { action: 'retry', message }
}
