'use client'

import { createContext, use, type ReactNode } from 'react'

import { useCartActions } from './useCartActions'

type Add = ReturnType<typeof useCartActions>['add']

const CartAddContext = createContext<Add | null>(null)

/**
 * As ações do carrinho de uma lista de cards (a grade do catálogo, a vitrine da
 * home): um `useCartActions` para a lista inteira, nunca um por card (cada um
 * tem a própria espera do carrinho salvo e o próprio prazo; 24 cards seriam 24).
 * Os cards só adicionam, então a lista passa só o `add` (estável: os cards não
 * redesenham a cada mudança do carrinho). A lista fica na tela quando um card
 * sai (filtro da vitrine), então o resultado da ação segue sendo visto.
 */
export function CartAddProvider({ children }: { children: ReactNode }) {
  const { add } = useCartActions()
  return <CartAddContext value={add}>{children}</CartAddContext>
}

/** O `add` da lista; o card fora de um `CartAddProvider` é erro de montagem. */
export function useCartAdd(): Add {
  const add = use(CartAddContext)
  if (!add) throw new Error('useCartAdd precisa de um CartAddProvider em volta da lista.')
  return add
}
