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
 * A carga nova do documento aberta por um link do próprio site: o "Finalizar compra" é um
 * `<a>` (o checkout abre numa carga nova, com a CSP rígida dele, D-0053), e a volta do login
 * no checkout e a ida de reserva à Confirmação também carregam a página inteira. Quem diz é
 * o navegador: o tipo `navigate` (o F5 é `reload`; o voltar, `back_forward`) e o `referrer`
 * da mesma origem (o endereço digitado não tem; o link de outro site traz a origem dele).
 * Depende da política de `referrer` da loja (`strict-origin-when-cross-origin`, em
 * `securityHeaders.ts`, a mesma padrão do navegador): com `no-referrer`, a carga nova
 * voltaria a deixar o foco onde está.
 */
function loadedByLinkFromSite(): boolean {
  if (typeof window === 'undefined') return false
  const [entry] = performance.getEntriesByType?.('navigation') ?? []
  if ((entry as PerformanceNavigationTiming | undefined)?.type !== 'navigate') return false
  try {
    return new URL(document.referrer).origin === location.origin
  } catch {
    return false
  }
}

/**
 * O foco no `h1` da tela que chega por navegação dentro do site (spec "Telas" 11): o
 * "Finalizar compra" do carrinho, o "Continuar" da Entrega, o "Alterar" do Pagamento, o
 * "voltar" do navegador ou a guarda que manda de uma tela à outra (o Next não move o
 * foco, que cairia no `body`). Na carga nova do documento (`useHydrating`) o foco fica
 * onde está, menos na que um link do site abriu (`loadedByLinkFromSite`). Na Entrega, um
 * pedido de foco pendente (`peekFocusRequest`: o CPF, a Cidade, a UF ou a forma de envio que o
 * Pagamento mandou corrigir) vale mais que o `h1`; nas outras telas ele não vale (é para um campo da
 * Entrega: se sobrou sem uso, o foco não pode cair no `body`).
 *
 * Se a hidratação falhar (uma extensão mexeu no HTML), o React desenha a tela de novo no
 * navegador e a carga nova passa por chegada de dentro do site: o `h1` recebe o foco.
 * Aceito: é raro, e o foco no título da tela não atrapalha ninguém (uma marca "o site já
 * montou" posta por um efeito da moldura não serve: com a página chegando em pedaços, a
 * tela pode hidratar depois desse efeito).
 *
 * Quem diz de onde a tela veio é a hidratação, não o estado do checkout (nasce de novo a
 * cada entrada no checkout) nem o endereço (a Entrega carregada no F5, deixada e reaberta
 * pelo carrinho, chega por navegação com o endereço da carga).
 *
 * Decidido na 1ª renderização da tela: o `DeliveryForm` consome o pedido de foco no
 * efeito dele, que roda antes do desta tela (os efeitos dos filhos vêm primeiro). O `h1`
 * leva o `ref` devolvido e `tabIndex={-1}` (focável só por script).
 */
export function useStepHeadingFocus(step: 'entrega' | 'pagamento' | 'confirmacao') {
  const { peekFocusRequest } = useCheckoutState()
  const heading = useRef<HTMLHeadingElement>(null)
  const hydrating = useHydrating()
  const [focusHeading] = useState(
    () =>
      (!hydrating || loadedByLinkFromSite()) && (step !== 'entrega' || peekFocusRequest() === null),
  )

  useEffect(() => {
    if (focusHeading) heading.current?.focus()
  }, [focusHeading])

  return heading
}
