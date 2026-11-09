'use client'

import React, {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react'

import type { CatalogQuery, SortKey } from '@/lib/catalog/params'

/** Navega para outra ordem compondo com a escolha atual da coluna de filtros. */
export type Sorter = (ordem: SortKey) => void

/** Nomes terminados em `Ref`: o React Compiler reconhece como refs (mutáveis fora do render). */
type Navigation = {
  sorterRef: RefObject<Sorter | null>
  /** A consulta que a gaveta empurrou e ainda não chegou (a coluna ainda vê o endereço antigo). */
  requestedRef: RefObject<CatalogQuery | null>
}

const NavigationContext = createContext<Navigation | null>(null)

/**
 * Liga a coluna de filtros ao "Ordenar por" e à gaveta (irmãos em partes
 * diferentes da página): a coluna registra como navega pela ordem e o select
 * usa isso, para uma mudança de ordem compor com a escolha pendente da coluna
 * (e cancelar a espera dela) em vez de duas navegações que se atropelam. A
 * gaveta registra a consulta que empurrou, para a ordem escolhida antes da
 * resposta levar o filtro recém-aplicado. Sem a coluna registrada (ou sem este
 * provedor), o select navega sozinho.
 */
export function CatalogNavigation({ children }: { children: ReactNode }) {
  const sorterRef = useRef<Sorter | null>(null)
  const requestedRef = useRef<CatalogQuery | null>(null)
  const value = useMemo(() => ({ sorterRef, requestedRef }), [sorterRef, requestedRef])
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>
}

/** A coluna registra a cada render (o fechamento vê o rascunho atual) e tira ao desmontar. */
export function useRegisterSorter(sorter: Sorter): void {
  const sorterRef = useSorter()
  useEffect(() => {
    if (!sorterRef) return
    sorterRef.current = sorter
    return () => {
      sorterRef.current = null
    }
  })
}

/** O select: a navegação registrada pela coluna, lida na hora do evento. */
export function useSorter(): RefObject<Sorter | null> | null {
  return useContext(NavigationContext)?.sorterRef ?? null
}

/** A gaveta escreve ao aplicar e limpa quando a navegação chega; a coluna lê ao ordenar. */
export function useRequested(): RefObject<CatalogQuery | null> | null {
  return useContext(NavigationContext)?.requestedRef ?? null
}
