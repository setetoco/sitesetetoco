'use client'

import React, {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { CatalogQuery, SortKey } from '@/lib/catalog/params'

/** Navega para outra ordem compondo com a escolha atual da coluna de filtros. */
export type Sorter = (ordem: SortKey) => void

type Navigation = {
  /**
   * A última consulta pedida por qualquer controle (coluna, gaveta, "Ordenar
   * por") e ainda não chegada; `null` quando o endereço manda.
   */
  requested: CatalogQuery | null
  /** Todo push de catálogo registra a consulta aqui, na hora (fora de `startTransition`). */
  request: (query: CatalogQuery) => void
  /** Nome em `Ref`: o React Compiler reconhece como ref (mutável fora do render). */
  sorterRef: RefObject<Sorter | null>
}

const NavigationContext = createContext<Navigation | null>(null)

/** Sem o provedor: nada pedido e registrar é inócuo (o controle navega sozinho). */
const NONE: Pick<Navigation, 'requested' | 'request'> = { requested: null, request: () => {} }

/**
 * Uma fonte só para "o que foi pedido e ainda não chegou" entre a coluna de
 * filtros, a gaveta e o "Ordenar por" (irmãos em partes diferentes da página).
 * Enquanto a resposta não vem, as props ainda são o endereço antigo; cada
 * controle parte de `requested ?? query` para a escolha de um não desfazer a
 * do outro, em qualquer ordem. O pedido cai em qualquer mudança de endereço:
 * ou foi ele que chegou, ou outra navegação (chip, voltar) o descartou. Um
 * pedido mais antigo nunca chega depois do mais novo por duas garantias: o
 * router do Next descarta a navegação enfileirada quando chega outra
 * (`actionQueue.pending.discarded`), e, quando o reducer resolve na hora (rota
 * já pré-carregada), o React entrelaça os `setState` em transição do router,
 * então os commits saem na ordem dos pedidos. A coluna ainda registra
 * como navega pela ordem: o select usa isso para compor com a escolha que ela
 * tem esperando os 250 ms (e cancelar a espera).
 */
export function CatalogNavigation({
  current,
  children,
}: {
  /** O endereço atual (`catalogHref(path, query)`). */
  current: string
  children: ReactNode
}) {
  const [requested, setRequested] = useState<CatalogQuery | null>(null)
  // Padrão do React para reagir a prop no render: endereço mudou, o pedido cai.
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setRequested(null)
  }
  const sorterRef = useRef<Sorter | null>(null)
  const value = useMemo(
    () => ({ requested, request: setRequested, sorterRef }),
    [requested, sorterRef],
  )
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

/** O pedido a caminho (`requested`) e como registrar o próprio (`request`). */
export function useRequested(): Pick<Navigation, 'requested' | 'request'> {
  return useContext(NavigationContext) ?? NONE
}
