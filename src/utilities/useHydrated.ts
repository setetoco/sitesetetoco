import { useSyncExternalStore } from 'react'

const subscribeNothing = () => () => {}

/**
 * `false` no servidor e no 1º desenho do navegador (a hidratação), `true` depois:
 * o que só existe com JavaScript entra sem diferença entre servidor e cliente.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
}
