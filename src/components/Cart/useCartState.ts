'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Cart, User } from '@/payload-types'
import { useAuth } from '@/providers/Auth'
import { useHydrated } from '@/utilities/useHydrated'

import { usePurchasedCartLeaving } from './PurchasedCartWatch'

/**
 * O navegador tem um carrinho salvo? Única leitura do `localStorage` do plugin
 * na loja: só a chave `cart` (a padrão do plugin, `defaultLocalStorage.key`; o
 * projeto não a muda; `tests/int/cart-state.int.spec.tsx` trava o nome contra o
 * plugin instalado). `localStorage` bloqueado: false.
 */
export function hasSavedCart(): boolean {
  // No servidor, sem tocar no `localStorage` (o Node avisaria a cada página).
  if (typeof window === 'undefined') return false
  try {
    return localStorage.getItem('cart') !== null
  } catch {
    return false
  }
}

const hasAccountCart = (user: User | null | undefined) => (user?.cart?.docs?.length ?? 0) > 0

const subscribeNothing = () => () => {}

const SAVED_CART_POLL_MS = 250

/**
 * O prazo para a recarga da saída do carrinho comprado acontecer: maior que o da espera do
 * carrinho, porque com a internet lenta a página nova ainda está a caminho.
 */
const EXIT_TIMEOUT_MS = 30_000

/**
 * Avisa quando a chave salva some. Quando o plugin não acha o carrinho salvo
 * (apagado, segredo errado), ele apaga a chave e não redesenha nada (os setters
 * dele recebem o `undefined` que já tinham); o `localStorage` não avisa a
 * própria aba, então é conferir de tempo em tempo. Sem a chave não há o que
 * esperar: avisa e para.
 */
function watchSavedCartRemoval(onRemoved: () => void) {
  const timer = setInterval(() => {
    if (hasSavedCart()) return
    clearInterval(timer)
    onRemoved()
  }, SAVED_CART_POLL_MS)
  return () => clearInterval(timer)
}

/**
 * Em que pé o carrinho está (spec, "Carregando"). O provider do plugin não diz
 * "terminei": sem carrinho salvo, `cart` fica `undefined` para sempre, igual a
 * enquanto busca. Então espera (`loading`) enquanto há o que esperar: o login
 * ainda respondendo (`useAuth().user` `undefined`), o carrinho da conta do
 * cliente logado ou a chave salva no navegador. Sem nada disso, `empty` na hora
 * (também quando o plugin descarta a chave no meio da espera). No dev, a chave
 * que o StrictMode apagou ao montar ainda conta (ver abaixo): lá, o carrinho
 * salvo que não existe mais dá `error` no prazo, não `empty`.
 * Passou `timeoutMs` esperando: `error` (nunca "vazio", seria aviso falso).
 * Cada espera tem o próprio prazo: quando ela acaba (o carrinho chegou ou não
 * há o que esperar), o prazo zera, e a próxima (o plugin zera o carrinho, o
 * login junta os carrinhos) começa em `loading`. Buscar de novo depois do
 * `error` é recarregar a página (`CartLoadError`).
 *
 * O carrinho de convidado já comprado, saindo do navegador (`PurchasedCartWatch`): `loading`
 * até a página recarregar (não recarregou no prazo: `error`). Ninguém desenha as linhas dele, e o "Adicionar" espera
 * (`useCartActions`) em vez de pôr o item num carrinho que já virou pedido. A tela que segura
 * a saída (o Pagamento acompanhando um pagamento, `holdsPurchased`) segue com o carrinho.
 */
export function useCartState(
  timeoutMs = 10_000,
  { holdsPurchased = false }: { holdsPurchased?: boolean } = {},
): {
  state: 'loading' | 'empty' | 'error' | 'ready'
} {
  const cart = useCart().cart as Cart | undefined
  const { user } = useAuth()
  // No servidor e na hidratação não dá para ler o `localStorage`: o estado nasce
  // `loading` (esqueleto, nunca "vazio" falso).
  const hydrated = useHydrated()
  // Lida a cada desenho e, enquanto o carrinho não chega, também quando some.
  const savedCart = useSyncExternalStore(
    cart ? subscribeNothing : watchSavedCartRemoval,
    hasSavedCart,
    () => false,
  )
  // No dev, o StrictMode roda os efeitos do plugin de novo ao montar a página e o
  // que grava a chave a apaga (o id do carrinho ainda não chegou; ela volta com
  // ele), antes do 1º desenho depois da hidratação. Por isso vale também a chave
  // do 1º desenho (o inicializador já roda no navegador, antes dos efeitos) até a
  // chave ou o carrinho aparecerem depois da hidratação; daí em diante, a chave
  // sumir é o plugin descartando. Na produção (sem StrictMode) a espera não existe.
  const [awaitingMountKey, setAwaitingMountKey] = useState(
    () => process.env.NODE_ENV !== 'production' && hasSavedCart(),
  )
  if (awaitingMountKey && hydrated && (savedCart || cart)) setAwaitingMountKey(false)
  const [timedOut, setTimedOut] = useState(false)

  const waiting =
    !hydrated ||
    (!cart && (user === undefined || hasAccountCart(user) || savedCart || awaitingMountKey))
  // Ajuste no desenho (padrão do React para estado que segue outro valor).
  if (!waiting && timedOut) setTimedOut(false)

  useEffect(() => {
    if (!waiting || timedOut) return
    const timer = setTimeout(() => setTimedOut(true), timeoutMs)
    return () => clearTimeout(timer)
  }, [waiting, timedOut, timeoutMs])

  // A tela que segura a saída (`holdsPurchased`) diz isso aqui, no próprio desenho: o vigia
  // só fica sabendo no efeito dela, um desenho depois.
  const leaving = usePurchasedCartLeaving() && !holdsPurchased
  // A recarga da saída pode não vir (cancelada com Esc, ou o navegador não deixou apagar as
  // chaves): no prazo dela, `error` em vez do esqueleto para sempre.
  const [exitTimedOut, setExitTimedOut] = useState(false)
  if (!leaving && exitTimedOut) setExitTimedOut(false)
  useEffect(() => {
    if (!leaving || exitTimedOut) return
    const timer = setTimeout(() => setExitTimedOut(true), EXIT_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [leaving, exitTimedOut])
  if (leaving) return { state: exitTimedOut ? 'error' : 'loading' }
  const state = waiting ? (timedOut ? 'error' : 'loading') : cart?.items?.length ? 'ready' : 'empty'
  return { state }
}
