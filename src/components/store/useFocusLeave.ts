'use client'

import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Um bloco que perde o foco sem ação do cliente, porque o que estava em foco saiu da tela: o
 * foco nunca fica no `body`.
 * - O bloco inteiro saiu (`visible` falso) com o foco nele: quem usa diz aonde o foco vai
 *   (`onLeave`), uma vez por saída.
 * - Só um controle dele saiu (um link do resumo) e o bloco ficou: o foco vai ao próprio bloco
 *   (`block`, focável).
 * Com o foco em outro lugar nada se move (WCAG 3.2.2). Tudo antes da pintura. Devolve os
 * tratadores de foco para o elemento do bloco (ou um em volta dele).
 */
export function useFocusLeave(
  block: RefObject<HTMLElement | null>,
  visible: boolean,
  onLeave: (() => void) | undefined,
) {
  // O React não avisa do `blur` de quem sai da tela: vale o último foco visto.
  const inside = useRef(false)
  const leave = useEffectEvent(() => onLeave?.())
  // A cada desenho: só age quando o foco estava no bloco e deixou de estar.
  useLayoutEffect(() => {
    if (!inside.current) return
    const active = document.activeElement
    if (block.current?.contains(active)) return
    inside.current = false
    // O foco tem dono em outro lugar.
    if (active && active !== document.body) return
    if (visible) block.current?.focus()
    else leave()
  })
  return {
    onFocus: () => {
      inside.current = true
    },
    onBlur: () => {
      inside.current = false
    },
  }
}
