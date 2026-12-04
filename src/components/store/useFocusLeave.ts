'use client'

import { useEffectEvent, useLayoutEffect, useRef } from 'react'

/**
 * Um bloco que sai da tela com o foco nele (ou num controle dele): quem usa diz aonde o
 * foco vai, em vez de o navegador o deixar no `body`. Devolve os tratadores de foco para o
 * elemento do bloco; o `onLeave` é chamado antes da pintura, uma vez por saída, e só quando o
 * foco estava nele (com o foco em outro lugar, nada se move: WCAG 3.2.2).
 */
export function useFocusLeave(visible: boolean, onLeave: (() => void) | undefined) {
  // O React não avisa do `blur` de quem sai da tela: o último foco visto é o que vale.
  const inside = useRef(false)
  const leave = useEffectEvent(() => onLeave?.())
  useLayoutEffect(() => {
    if (visible || !inside.current) return
    inside.current = false
    leave()
  }, [visible])
  return {
    onFocus: () => {
      inside.current = true
    },
    onBlur: () => {
      inside.current = false
    },
  }
}
