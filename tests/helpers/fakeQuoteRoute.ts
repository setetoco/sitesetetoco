import { vi } from 'vitest'
import type { QuoteBody } from '@/lib/shipping/contract'

/** O que a rota de cotação falsa responde: o status HTTP e o corpo. */
export type QuoteReply = { status: number; body: unknown }

/** Uma cotação que deu certo (200). */
export const quoteOk = (body: QuoteBody): QuoteReply => ({ status: 200, body })

/** Como o `fetch` de verdade: o `signal` abortado rejeita o pedido na hora, mesmo sem resposta. */
function untilAborted<T>(reply: Promise<T> | T, signal?: AbortSignal | null): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    Promise.resolve(reply).then(resolve, reject)
  })
}

/**
 * O `fetch` da página com só a rota `POST /carrinho/frete` (outro pedido lança): `route`
 * diz o que ela responde (cada teste programa e o `afterEach` limpa), `signals` guarda o
 * `signal` de cada pedido (o teste confere que o de antes foi abortado). O teste põe o
 * `fetch` no global (`vi.stubGlobal`).
 */
export function fakeQuoteRoute() {
  const route =
    vi.fn<(request: { cep: string; itens: unknown[] }) => Promise<QuoteReply> | QuoteReply>()
  const signals: AbortSignal[] = []
  async function fetch(url: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (String(url) !== '/carrinho/frete' || init?.method !== 'POST') {
      throw new Error(`pedido inesperado: ${String(url)}`)
    }
    if (init.signal) signals.push(init.signal)
    const { status, body } = await untilAborted(route(JSON.parse(String(init.body))), init.signal)
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { route, signals, fetch }
}
