'use client'

import { useEffect, useEffectEvent } from 'react'

import type { CheckoutPrevious } from '@/lib/checkout/contract'

import { fetchPreviousAttempt } from './api'

/** A consulta do pagamento anterior: uma a cada 5 s com a aba à vista (como o `useStatusWatch`). */
const WATCH_MS = 5_000
/** O prazo da última consulta, na hora em que a espera acaba. */
const LAST_CHECK_MS = 10_000
/** O maior prazo do `setTimeout` (acima dele, dispara na hora). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * A espera do pagamento anterior (P-1112), depois do 503 `conferindo_anterior`: pergunta à rota só
 * de leitura (`fetchPreviousAttempt`) na hora e a cada 5 s, só com a aba à vista (escondida, para;
 * ao voltar, pergunta na hora), uma pergunta por vez (sair ou pausar aborta a que está no ar):
 * - cada resposta vai a `answer`, que devolve `true` para parar a espera (`comprado`, `livre`);
 * - 401 (a conta saiu) → `signedOut`, e a espera para;
 * - `conferindo`, sem conexão ou erro: segue no próximo ciclo, sem aviso.
 * No `until`, a espera para e pergunta uma última vez, com prazo de 10 s: `expired` recebe a
 * resposta, ou `null` (nenhuma no prazo). Um `round` novo (o "Conferir") recomeça na hora.
 */
export function usePreviousWatch(
  watch: { cartID: number; until: string; round: number } | null,
  on: {
    answer: (previous: CheckoutPrevious) => boolean
    expired: (previous: CheckoutPrevious | null) => void
    signedOut: () => void
  },
) {
  const answer = useEffectEvent((previous: CheckoutPrevious) => on.answer(previous))
  const expired = useEffectEvent((previous: CheckoutPrevious | null) => on.expired(previous))
  const signedOut = useEffectEvent(() => on.signedOut())
  const cartID = watch?.cartID
  const until = watch?.until
  const round = watch?.round

  useEffect(() => {
    if (cartID === undefined || !until) return
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let clock: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const visible = () => document.visibilityState === 'visible'
    const pause = () => {
      clearTimeout(timer)
      controller?.abort()
    }
    const onVisibility = () => (visible() ? void check() : pause())
    const stop = () => {
      stopped = true
      pause()
      clearTimeout(clock)
      document.removeEventListener('visibilitychange', onVisibility)
    }

    const check = async () => {
      if (stopped) return
      pause()
      const current = (controller = new AbortController())
      let previous: CheckoutPrevious | 'signedOut' | null
      try {
        previous = await fetchPreviousAttempt(cartID, current.signal)
      } catch {
        return // abortada: quem abortou decide o próximo passo
      }
      if (stopped) return
      if (previous === 'signedOut') {
        stop()
        return signedOut()
      }
      if (previous && answer(previous)) return stop()
      if (visible()) timer = setTimeout(() => void check(), WATCH_MS)
    }

    // O relógio da espera: na hora marcada, a última pergunta (aba à vista ou não).
    const expire = async () => {
      stop()
      const current = (controller = new AbortController())
      let read: CheckoutPrevious | 'signedOut' | null = null
      const answered = fetchPreviousAttempt(cartID, current.signal).then(
        (previous) => {
          read = previous
        },
        () => undefined, // abortada
      )
      const deadline = new Promise<void>((resolve) => {
        clock = setTimeout(resolve, LAST_CHECK_MS)
      })
      await Promise.race([answered, deadline])
      clearTimeout(clock)
      // Abortada antes do prazo: a tela saiu, e a última pergunta não decide mais nada.
      if (current.signal.aborted) return
      current.abort()
      // Atribuída no `then`: o TypeScript não a vê mudar.
      const last = read as CheckoutPrevious | 'signedOut' | null
      if (last === 'signedOut') signedOut()
      else expired(last)
    }
    const left = Date.parse(until) - Date.now()
    if (left <= MAX_TIMEOUT_MS) clock = setTimeout(() => void expire(), Math.max(0, left))

    document.addEventListener('visibilitychange', onVisibility)
    if (visible()) void check()
    return stop
  }, [cartID, until, round])
}
