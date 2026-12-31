'use client'

import { useEffect, useEffectEvent } from 'react'

import type { CheckoutStatus } from '@/lib/checkout/contract'

import { fetchCheckoutStatus, type CheckoutStatusResult } from './api'

/** A espera pelo estado da compra: uma consulta a cada 5 s com a aba à vista. */
const WATCH_MS = 5_000
/** O prazo da última consulta, na hora em que a espera acaba. */
const LAST_CHECK_MS = 10_000
/** O maior prazo do `setTimeout` (acima dele, dispara na hora). */
export const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * Espera pelo estado da compra de uma tentativa (spec "Telas" 15 e 17; Servidor 7): o
 * estado pela `reference`, a cada 5 s (a 1ª consulta já na hora com `now`), só com a
 * aba à vista (escondida, para; ao voltar, confere na hora), uma consulta por vez
 * (sair ou pausar aborta a que está no ar). Quem usa decide o que é final:
 * - cada estado lido vai a `status`, que devolve `true` para parar a espera;
 * - 400/404 (referência que o servidor não conhece, ou de outra conta) → `lost`, e a espera para;
 * - 401 (a conta saiu) → `signedOut`, e a espera para; sem ele, segue como sem conexão;
 * - sem conexão ou 503: segue no próximo ciclo, sem aviso.
 * No `until` a espera para e o estado é conferido uma última vez, com prazo de 10 s:
 * `expired` recebe o estado lido, ou `null` (nenhuma resposta com estado no prazo), e se ficou
 * sem resposta (`unanswered`: sem conexão, prazo, erro, limite, resposta torta; o 400/404 da
 * referência desconhecida é uma resposta).
 * Um `round` novo recomeça a espera já com uma consulta.
 */
export function useStatusWatch(
  watch: { reference: string; until: string; now: boolean } | null,
  round: number,
  on: {
    status: (status: CheckoutStatus, reference: string) => boolean
    expired: (status: CheckoutStatus | null, reference: string, unanswered: boolean) => void
    lost: () => void
    signedOut?: (reference: string) => void
  },
) {
  const status = useEffectEvent((read: CheckoutStatus, reference: string) =>
    on.status(read, reference),
  )
  const expired = useEffectEvent(
    (read: CheckoutStatus | null, reference: string, unanswered: boolean) =>
      on.expired(read, reference, unanswered),
  )
  const lost = useEffectEvent(() => on.lost())
  /** O 401 com quem o trate: `true` se a espera acabou. */
  const leftOn401 = useEffectEvent((result: CheckoutStatusResult, reference: string) => {
    if (result.ok || result.httpStatus !== 401 || !on.signedOut) return false
    on.signedOut(reference)
    return true
  })
  const reference = watch?.reference
  const until = watch?.until
  const now = round > 0 || watch?.now

  useEffect(() => {
    if (!reference || !until) return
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
      let result: CheckoutStatusResult
      try {
        result = await fetchCheckoutStatus(reference, current.signal)
      } catch {
        return // abortada: quem abortou decide o próximo passo
      }
      if (stopped) return
      if (result.ok) {
        if (status(result.status, reference)) return stop()
      } else if (result.httpStatus === 400 || result.httpStatus === 404) {
        stop()
        return lost()
      } else if (leftOn401(result, reference)) {
        return stop()
      }
      if (visible()) timer = setTimeout(() => void check(), WATCH_MS)
    }

    // O relógio da espera: na hora marcada, a última consulta (aba à vista ou não).
    const expire = async () => {
      stop()
      const current = (controller = new AbortController())
      let last: CheckoutStatusResult | null = null
      const answered = fetchCheckoutStatus(reference, current.signal).then(
        (result) => {
          last = result
        },
        () => undefined, // abortada
      )
      const deadline = new Promise<void>((resolve) => {
        clock = setTimeout(resolve, LAST_CHECK_MS)
      })
      await Promise.race([answered, deadline])
      clearTimeout(clock)
      // Abortada antes do prazo: a tela saiu, e a última consulta não decide mais nada.
      if (current.signal.aborted) return
      current.abort()
      // Atribuída no `then`: o TypeScript não a vê mudar.
      const result = last as CheckoutStatusResult | null
      if (result && leftOn401(result, reference)) return
      const unanswered =
        !result || (!result.ok && result.httpStatus !== 400 && result.httpStatus !== 404)
      expired(result?.ok ? result.status : null, reference, unanswered)
    }
    const left = Date.parse(until) - Date.now()
    if (left <= MAX_TIMEOUT_MS) clock = setTimeout(() => void expire(), Math.max(0, left))

    document.addEventListener('visibilitychange', onVisibility)
    if (now) void check()
    else if (visible()) timer = setTimeout(() => void check(), WATCH_MS)
    return stop
  }, [reference, until, round, now])
}
