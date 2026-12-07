import { fetchCheckoutAttempt } from './api'

/** Entre uma pergunta e outra do "Conferir". */
const CHECK_INTERVAL_MS = 2_000
/**
 * Por quanto tempo o "Conferir" repete sem achar nada antes de concluir (decisão do dono,
 * 07/12/2026): o pedido pode ainda estar a caminho do servidor, antes de gravar a marca.
 */
const CHECK_WINDOW_MS = 10_000

/**
 * O "Conferir" do Cartão (G10a-2): pergunta pela tentativa do clique (`fetchCheckoutAttempt`)
 * a cada `CHECK_INTERVAL_MS`.
 * - achou, ou o carrinho já foi pago por outra tentativa → `{ reference }` (a tela a
 *   acompanha pelo estado da compra; paga → a Confirmação);
 * - o pedido ainda em andamento no servidor → `processing()` e segue perguntando, sem prazo
 *   (a marca do servidor vence sozinha: no prazo do pagamento, ou mais um prazo se o
 *   servidor a renovou antes de gravar a tentativa);
 * - nada por `CHECK_WINDOW_MS` → `'none'`;
 * - sem resposta (rede, erro) → `'unknown'`: a tela não conclui nada;
 * - a tela saiu (`signal`) → `'left'`: para de perguntar.
 */
export async function checkAttempt(input: {
  cartID: number
  secret: string | null
  click: string
  processing: () => void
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
    if (found.estado === 'processando') input.processing()
    else if (Date.now() - started >= CHECK_WINDOW_MS) return 'none'
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS))
    if (signal.aborted) return 'left'
  }
}
