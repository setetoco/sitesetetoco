'use client'

import React, {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from 'react'

import type { SortKey } from '@/lib/catalog/params'

/** Navega para outra ordem compondo com a escolha atual da coluna de filtros. */
export type Sorter = (ordem: SortKey) => void

const SorterContext = createContext<RefObject<Sorter | null> | null>(null)

/**
 * Liga a coluna de filtros ao "Ordenar por" (irmãos em partes diferentes da
 * página): a coluna registra como navega pela ordem e o select usa isso, para
 * uma mudança de ordem compor com a escolha pendente da coluna (e cancelar a
 * espera dela) em vez de duas navegações que se atropelam. Sem a coluna
 * registrada (ou sem este provedor), o select navega sozinho.
 */
export function CatalogNavigation({ children }: { children: ReactNode }) {
  const sorter = useRef<Sorter | null>(null)
  return <SorterContext.Provider value={sorter}>{children}</SorterContext.Provider>
}

/** A coluna registra a cada render (o fechamento vê o rascunho atual) e tira ao desmontar. */
export function useRegisterSorter(sorter: Sorter): void {
  const ref = useContext(SorterContext)
  useEffect(() => {
    if (!ref) return
    ref.current = sorter
    return () => {
      ref.current = null
    }
  })
}

/** O select: a navegação registrada pela coluna, lida na hora do evento. */
export function useSorter(): RefObject<Sorter | null> | null {
  return useContext(SorterContext)
}
