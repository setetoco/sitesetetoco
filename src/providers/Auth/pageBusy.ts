'use client'

import { useEffect } from 'react'

/**
 * Um pagamento em envio, ou a página do banco aberta: recarregar esta página agora perderia a resposta. A
 * conta que sai em outra aba espera acabar (`useStoredPageGuard`).
 */
let busy = 0
const waiting = new Set<() => void>()
export const pageBusy = (): boolean => busy > 0

/** Ouve o fim do que segura a página; devolve como parar de ouvir. */
export function onPageFree(listener: () => void): () => void {
  waiting.add(listener)
  return () => void waiting.delete(listener)
}

export function usePageBusy(active: boolean): void {
  useEffect(() => {
    if (!active) return
    busy += 1
    return () => {
      busy -= 1
      if (busy === 0) for (const listener of waiting) listener()
    }
  }, [active])
}
