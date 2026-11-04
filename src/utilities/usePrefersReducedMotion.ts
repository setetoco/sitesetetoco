import * as React from 'react'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/**
 * `prefers-reduced-motion: reduce` do sistema, acompanhando a mudança no meio
 * da sessão. No servidor é `false`. Sem dependências: serve ao carrossel e à
 * barra de avisos sem levar o Embla junto.
 */
export function usePrefersReducedMotion() {
  return React.useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION)
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  )
}
