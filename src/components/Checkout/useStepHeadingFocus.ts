'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { useCheckoutState } from './CheckoutState'

const subscribe = () => () => {}

/**
 * `true` só enquanto o React hidrata o HTML do servidor: a carga nova do documento
 * (endereço aberto direto ou F5). A tela que chega por navegação dentro do site monta
 * direto no navegador e nunca passa por aqui (o React só lê o 3º argumento do
 * `useSyncExternalStore` no servidor e na hidratação).
 */
function useHydrating() {
  return useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  )
}

/**
 * O foco no `h1` da tela que chega por navegação dentro do site (spec "Telas" 11): o
 * "Finalizar compra" do carrinho, o "Continuar" da Entrega, o "Alterar" do Pagamento, o
 * "voltar" do navegador ou a guarda que manda de uma tela à outra (o Next não move o
 * foco, que cairia no `body`). Na carga nova do documento (`useHydrating`) o foco fica
 * onde está. Um pedido de foco pendente (`peekFocusRequest`: o CPF ou o CEP que o
 * Pagamento mandou corrigir) vale mais que o `h1`.
 *
 * Quem diz de onde a tela veio é a hidratação, não o estado do checkout (nasce de novo a
 * cada entrada no checkout) nem o endereço (a Entrega carregada no F5, deixada e reaberta
 * pelo carrinho, chega por navegação com o endereço da carga).
 *
 * Decidido na 1ª renderização da tela: o `DeliveryForm` consome o pedido de foco no
 * efeito dele, que roda antes do desta tela (os efeitos dos filhos vêm primeiro). O `h1`
 * leva o `ref` devolvido e `tabIndex={-1}` (focável só por script).
 */
export function useStepHeadingFocus() {
  const { peekFocusRequest } = useCheckoutState()
  const heading = useRef<HTMLHeadingElement>(null)
  const hydrating = useHydrating()
  const [focusHeading] = useState(() => !hydrating && peekFocusRequest() === null)

  useEffect(() => {
    if (focusHeading) heading.current?.focus()
  }, [focusHeading])

  return heading
}
