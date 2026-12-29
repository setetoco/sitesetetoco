'use client'

import { useCallback, useEffect, useState } from 'react'

/** Quanto o botão espera a página sair depois de a conta entrar. */
export const LEAVING_TIMEOUT_MS = 20_000

/**
 * A conta entrou e a página vai sair (a junção do carrinho e a página inteira no destino): o
 * botão segue ocupado até lá. Se ela não sair, o botão volta a valer: a recarga cancelada (nenhum
 * evento avisa, só o tempo) ou a volta pelo histórico a esta página guardada pelo navegador
 * (`pageshow` com `persisted`; o da carga comum, com a página ainda chegando, não conta).
 */
export function useLeaving(): [leaving: boolean, leave: () => void] {
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (!leaving) return
    const stay = () => setLeaving(false)
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) stay()
    }
    const timer = setTimeout(stay, LEAVING_TIMEOUT_MS)
    window.addEventListener('pageshow', shown)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pageshow', shown)
    }
  }, [leaving])
  return [leaving, useCallback(() => setLeaving(true), [])]
}
