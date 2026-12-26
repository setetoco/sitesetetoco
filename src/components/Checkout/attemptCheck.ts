import { CHECK_WINDOW_MS, PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'

import { fetchCheckoutAttempt } from './api'

/** Entre uma pergunta e outra do "Conferir". */
const CHECK_INTERVAL_MS = 2_000

/**
 * A hora do envio de cada clique, nesta aba (os últimos `SENT_KEPT`): no `sessionStorage`, que
 * sobrevive ao módulo recarregado (remontagem, HMR; P-1154), e na memória, para o armazenamento
 * bloqueado. Só o código aleatório do clique e a hora: nada da cliente.
 */
const sentAt = new Map<string, number>()
const SENT_KEPT = 20
const SENT_KEY = 'checkout-envios'

/** Os envios guardados na aba, do mais velho ao mais novo; ilegível ou bloqueado, nenhum. */
function storedSent(): [string, number][] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(SENT_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is [string, number] =>
        Array.isArray(entry) && typeof entry[0] === 'string' && Number.isFinite(entry[1]),
    )
  } catch {
    return []
  }
}

/**
 * Guarda a hora em que o clique foi enviado ao servidor: o "Conferir" desse clique só conclui
 * "não encontramos" depois que o servidor já não pode criar a tentativa dele (`checkAttempt`).
 */
export function markSent(click: string): void {
  const now = Date.now()
  sentAt.set(click, now)
  if (sentAt.size > SENT_KEPT) sentAt.delete(sentAt.keys().next().value!)
  try {
    const kept = [...storedSent().filter(([stored]) => stored !== click), [click, now]]
    sessionStorage.setItem(SENT_KEY, JSON.stringify(kept.slice(-SENT_KEPT)))
  } catch {
    // Armazenamento bloqueado ou cheio: fica a memória desta aba.
  }
}

/** A hora do envio do clique: a da memória, ou a guardada na aba. */
const sentOf = (click: string): number | undefined =>
  sentAt.get(click) ?? storedSent().find(([stored]) => stored === click)?.[1]

/**
 * O "Conferir" do Cartão (G10a-2): pergunta pela tentativa do clique (`fetchCheckoutAttempt`)
 * a cada `CHECK_INTERVAL_MS`.
 * - achou, ou o carrinho já foi pago por outra tentativa → `{ reference }` (a tela a
 *   acompanha pelo estado da compra; paga → a Confirmação);
 * - nada → `'none'`, só quando o servidor já não pode criar a tentativa desse clique: ele a
 *   cria até `ATTEMPT_CUTOFF_MS` depois da chegada do pedido, e a tela pergunta até
 *   `PAYMENT_DEADLINE_MS` + `CHECK_WINDOW_MS` depois do envio (`markSent`, guardado na aba; 20 s de folga para
 *   o pedido chegar), e no mínimo `CHECK_WINDOW_MS` depois do "Conferir". A resposta perdida
 *   cedo (rede caída aos 3 s) não conclui "não encontramos" com o pedido ainda no servidor;
 *   e pagar de novo nessa espera não cobra duas vezes (a tentativa pendente é a marca de "em
 *   andamento", D-0049, uma por carrinho);
 * - sem resposta (rede, erro) → `'unknown'`: a tela não conclui nada;
 * - a conta saiu → `'signedOut'`: a tela pede para entrar;
 * - a tela saiu (`signal`) → `'left'`: para de perguntar.
 */
export async function checkAttempt(input: {
  cartID: number
  click: string
  signal: AbortSignal
}): Promise<{ reference: string } | 'none' | 'unknown' | 'left' | 'signedOut'> {
  const { cartID, click, signal } = input
  const started = Date.now()
  const sent = sentOf(click)
  const until = Math.max(
    started + CHECK_WINDOW_MS,
    sent === undefined ? 0 : sent + PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS,
  )
  for (;;) {
    const found = await fetchCheckoutAttempt({ cartID, click })
    if (signal.aborted) return 'left'
    if (found === null) return 'unknown'
    if (found === 'signedOut') return found
    // A tentativa do clique, ou a que pagou o carrinho: a tela a acompanha (paga → Confirmação).
    if (found.estado === 'encontrada' || found.estado === 'comprado') {
      return { reference: found.reference }
    }
    if (Date.now() >= until) return 'none'
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS))
    if (signal.aborted) return 'left'
  }
}
