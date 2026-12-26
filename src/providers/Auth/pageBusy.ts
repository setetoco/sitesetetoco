'use client'

import { useEffect } from 'react'

/**
 * O que o Pagamento diz à guarda da página (`useStoredPageGuard`), para a conta que sai em outra aba.
 *
 * Ocupada: um pagamento em envio, ou a página do banco aberta. Recarregar agora perderia a resposta; a
 * guarda espera acabar.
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
      // Depois deste desenho: do envio à página do banco, uma peça solta e a outra segura.
      queueMicrotask(() => {
        if (busy === 0) for (const listener of waiting) listener()
      })
    }
  }, [active])
}

/** As tentativas que a tela acompanha (o Pix à vista, a confirmação, a página do banco), a última no fim. */
const watched = new Map<symbol, string>()
export const watchedPurchase = (): string | undefined => [...watched.values()].at(-1)

/** A tela acompanha esta tentativa: a cliente pode já ter pago, e o login a leva de volta a ela. */
export function useWatchedPurchase(reference: string | null | undefined): void {
  useEffect(() => {
    if (!reference) return
    const key = Symbol(reference)
    watched.set(key, reference)
    return () => void watched.delete(key)
  }, [reference])
}
