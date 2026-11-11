'use client'

import { useEffect, type RefObject } from 'react'

/**
 * Barra presa embaixo da tela (a do resumo do carrinho, abaixo de `lg`). Ela
 * mede a própria altura e põe na variável `--altura-barra-fixa` da página; o
 * `tokens.css` usa a variável como espaço no fim da página e no
 * `scroll-padding-bottom` (o fim do conteúdo e o foco não ficam atrás da barra),
 * e o toast sobe a mesma altura (`ui/sonner.tsx`). Sem barra, a variável não
 * existe (vale 0); com a barra escondida (`display: none`), ela mede 0.
 */
const FIXED_BAR_VAR = '--altura-barra-fixa'

/** A altura da barra, para somar a uma distância do pé da tela. */
export const FIXED_BAR_SPACE = `var(${FIXED_BAR_VAR}, 0px)`

export function useFixedBarSpace(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const page = document.documentElement.style
    const observer = new ResizeObserver(([entry]) => {
      page.setProperty(FIXED_BAR_VAR, `${entry?.borderBoxSize[0]?.blockSize ?? 0}px`)
    })
    observer.observe(bar)
    return () => {
      observer.disconnect()
      page.removeProperty(FIXED_BAR_VAR)
    }
  }, [ref])
}
