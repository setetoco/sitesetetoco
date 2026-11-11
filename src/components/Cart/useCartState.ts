'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import type { Cart, User } from '@/payload-types'
import { useAuth } from '@/providers/Auth'

/**
 * O navegador tem um carrinho salvo? Única leitura do `localStorage` do plugin
 * na loja: só a chave `cart` (a padrão do plugin, `defaultLocalStorage.key`; o
 * projeto não a muda; `tests/int/cart-state.int.spec.tsx` trava o nome contra o
 * plugin instalado). `localStorage` bloqueado: false.
 */
export function hasSavedCart(): boolean {
  try {
    return localStorage.getItem('cart') !== null
  } catch {
    return false
  }
}

const hasAccountCart = (user: User | null | undefined) => (user?.cart?.docs?.length ?? 0) > 0

// No servidor e no 1º desenho do navegador (hidratação) não dá para ler o
// `localStorage`: o estado nasce `loading` (esqueleto, nunca "vazio" falso).
const subscribeNothing = () => () => {}
const useHydrated = () =>
  useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )

/**
 * Em que pé o carrinho está (spec, "Carregando"). O provider do plugin não diz
 * "terminei": sem carrinho salvo, `cart` fica `undefined` para sempre, igual a
 * enquanto busca. Então espera (`loading`) enquanto há o que esperar: o login
 * ainda respondendo (`useAuth().user` `undefined`), o carrinho da conta do
 * cliente logado ou a chave salva no navegador. Sem nada disso, `empty` na hora.
 * Passou `timeoutMs` esperando: `error` (nunca "vazio", seria aviso falso);
 * `retry` volta a esperar.
 */
export function useCartState(timeoutMs = 10_000): {
  state: 'loading' | 'empty' | 'error' | 'ready'
  retry: () => void
} {
  const cart = useCart().cart as Cart | undefined
  const { user } = useAuth()
  const hydrated = useHydrated()
  const [timedOut, setTimedOut] = useState(false)

  const waiting =
    !hydrated || (!cart && (user === undefined || hasAccountCart(user) || hasSavedCart()))

  useEffect(() => {
    if (!waiting || timedOut) return
    const timer = setTimeout(() => setTimedOut(true), timeoutMs)
    return () => clearTimeout(timer)
  }, [waiting, timedOut, timeoutMs])

  const retry = useCallback(() => setTimedOut(false), [])

  const state = waiting ? (timedOut ? 'error' : 'loading') : cart?.items?.length ? 'ready' : 'empty'
  return { state, retry }
}
