import { CHECK_WINDOW_MS, PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'

import { fetchCheckoutAttempt } from './api'

/** Entre uma pergunta e outra do "Conferir". */
const CHECK_INTERVAL_MS = 2_000

/** A hora do envio de cada clique, só nesta aba (os últimos `SENT_KEPT`). */
const sentAt = new Map<string, number>()
const SENT_KEPT = 20

/**
 * Guarda a hora em que o clique foi enviado ao servidor: o "Conferir" desse clique só conclui
 * "não encontramos" depois que o servidor já não pode criar a tentativa dele (`checkAttempt`).
 */
export function markSent(click: string): void {
  sentAt.set(click, Date.now())
  if (sentAt.size > SENT_KEPT) sentAt.delete(sentAt.keys().next().value!)
}

/**
 * O "Conferir" do Cartão (G10a-2): pergunta pela tentativa do clique (`fetchCheckoutAttempt`)
 * a cada `CHECK_INTERVAL_MS`.
 * - achou, ou o carrinho já foi pago por outra tentativa → `{ reference }` (a tela a
 *   acompanha pelo estado da compra; paga → a Confirmação);
 * - nada → `'none'`, só quando o servidor já não pode criar a tentativa desse clique: ele a
 *   cria até `ATTEMPT_CUTOFF_MS` depois da chegada do pedido, e a tela pergunta até
 *   `PAYMENT_DEADLINE_MS` + `CHECK_WINDOW_MS` depois do envio (`markSent`; 20 s de folga para
 *   o pedido chegar), e no mínimo `CHECK_WINDOW_MS` depois do "Conferir". A resposta perdida
 *   cedo (rede caída aos 3 s) não conclui "não encontramos" com o pedido ainda no servidor;
 *   e pagar de novo nessa espera não cobra duas vezes (a tentativa pendente é a marca de "em
 *   andamento", D-0049, uma por carrinho);
 * - sem resposta (rede, erro) → `'unknown'`: a tela não conclui nada;
 * - a tela saiu (`signal`) → `'left'`: para de perguntar.
 */
export async function checkAttempt(input: {
  cartID: number
  secret: string | null
  click: string
  signal: AbortSignal
}): Promise<{ reference: string } | 'none' | 'unknown' | 'left'> {
  const { cartID, secret, click, signal } = input
  const started = Date.now()
  const sent = sentAt.get(click)
  const until = Math.max(
    started + CHECK_WINDOW_MS,
    sent === undefined ? 0 : sent + PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS,
  )
  for (;;) {
    const found = await fetchCheckoutAttempt({ cartID, secret, click })
    if (signal.aborted) return 'left'
    if (found === null) return 'unknown'
    // A tentativa do clique, ou a que pagou o carrinho: a tela a acompanha (paga → Confirmação).
    if (found.estado === 'encontrada' || found.estado === 'comprado') {
      return { reference: found.reference }
    }
    if (Date.now() >= until) return 'none'
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS))
    if (signal.aborted) return 'left'
  }
}
