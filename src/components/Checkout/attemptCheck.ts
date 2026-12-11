import { CHECK_WINDOW_MS } from '@/lib/checkout/deadline'

import { fetchCheckoutAttempt } from './api'

/** Entre uma pergunta e outra do "Conferir". */
const CHECK_INTERVAL_MS = 2_000

/**
 * O "Conferir" do Cartão (G10a-2): pergunta pela tentativa do clique (`fetchCheckoutAttempt`)
 * a cada `CHECK_INTERVAL_MS`.
 * - achou, ou o carrinho já foi pago por outra tentativa → `{ reference }` (a tela a
 *   acompanha pelo estado da compra; paga → a Confirmação);
 * - nada por `CHECK_WINDOW_MS` → `'none'`. O pedido pode ainda estar no servidor, antes de
 *   criar a tentativa: pagar de novo não cobra duas vezes, porque a tentativa pendente é a
 *   marca de "em andamento" (D-0049) e só uma é criada por carrinho; e o servidor não a cria
 *   depois do prazo (`ATTEMPT_CUTOFF_MS`);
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
  for (;;) {
    const found = await fetchCheckoutAttempt({ cartID, secret, click })
    if (signal.aborted) return 'left'
    if (found === null) return 'unknown'
    // A tentativa do clique, ou a que pagou o carrinho: a tela a acompanha (paga → Confirmação).
    if (found.estado === 'encontrada' || found.estado === 'comprado') {
      return { reference: found.reference }
    }
    if (Date.now() - started >= CHECK_WINDOW_MS) return 'none'
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS))
    if (signal.aborted) return 'left'
  }
}
