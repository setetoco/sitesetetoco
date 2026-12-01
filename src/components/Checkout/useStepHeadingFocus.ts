'use client'

import { useEffect, useRef, useState } from 'react'

import { useCheckoutState } from './CheckoutState'

/**
 * O foco no `h1` da tela ao trocar de tela dentro do checkout (spec "Telas" 11): o
 * "Continuar" da Entrega, o "Alterar" do Pagamento, o "voltar" do navegador ou a guarda
 * que manda de uma tela à outra (o Next não move o foco, que cairia no `body`). Na 1ª
 * carga (vinda de fora do checkout ou F5) o foco fica onde está. Um pedido de foco
 * pendente (`peekFocusRequest`: o CPF ou o CEP que o Pagamento mandou corrigir) vale
 * mais que o `h1`.
 *
 * Decidido na 1ª renderização da tela: o `DeliveryForm` consome o pedido de foco no
 * efeito dele, que roda antes do desta tela (os efeitos dos filhos vêm primeiro). O `h1`
 * leva o `ref` devolvido e `tabIndex={-1}` (focável só por script).
 */
export function useStepHeadingFocus() {
  const { screenOpened, markScreenOpened, peekFocusRequest } = useCheckoutState()
  const heading = useRef<HTMLHeadingElement>(null)
  const [focusHeading] = useState(() => screenOpened() && peekFocusRequest() === null)

  useEffect(() => {
    markScreenOpened()
    if (focusHeading) heading.current?.focus()
  }, [focusHeading, markScreenOpened])

  return heading
}
