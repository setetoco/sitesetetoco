'use client'

import { useLayoutEffect } from 'react'

import type { User } from '@/payload-types'

/** De quem são as telas montadas agora, a última no fim. */
const owners = new Map<symbol, User['id']>()
const listeners = new Set<() => void>()

/** A conta dos dados que o servidor pôs nesta página; `undefined`, nenhum. */
export const pageOwner = (): User['id'] | undefined => [...owners.values()].at(-1)

/** Ouve a tela de uma conta que aparece; devolve como parar de ouvir. */
export function onPageOwner(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Diz de qual conta são os dados da tela que o servidor montou. Quem está logado, lido pelo navegador, pode
 * ser outro: a aba aberta antes do login chega aqui por um link, e a conta pode sair em outra aba com esta
 * ainda carregando. A guarda da página (`useStoredPageGuard`) compara os dois. Toda página com
 * `signedInOrLogin` a leva.
 */
export function PageOwner({ account }: { account: User['id'] }) {
  // Antes do 1º quadro: a tela de quem já saiu nem chega a aparecer.
  useLayoutEffect(() => {
    const key = Symbol(account)
    owners.set(key, account)
    for (const listener of listeners) listener()
    return () => void owners.delete(key)
  }, [account])
  return null
}
