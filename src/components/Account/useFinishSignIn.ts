'use client'

import { useCallback } from 'react'

import {
  forgetGuestCartNote,
  reloadTo,
  rememberJoinNotice,
  useJoinGuestCart,
} from '@/components/Cart/useJoinGuestCart'
import { claimSavedShipping } from '@/components/Cart/useShippingQuote'
import { forgetCheckoutOfOthers } from '@/components/Checkout/CheckoutState'
import type { User } from '@/payload-types'

import { destinationFor } from './destination'
import { forgetPendingSignUp } from './pendingSignUp'

/**
 * Depois de entrar (login, código do cadastro, nova senha): o carrinho de convidado deste aparelho
 * vai para a conta (`useJoinGuestCart`), o aviso dela fica para a página seguinte
 * (`CartJoinWatch`) e a página abre inteira em `redirect`, para o provider do carrinho montar de
 * novo com a conta. A junção que lança conta como falha: a conta já entrou, e a página segue.
 * O admin só segue para o destino.
 *
 * Antes de tudo, os dados da Entrega que outra conta deixou neste aparelho saem (a sessão dela
 * venceu, sem o "Sair"): valem só para a conta que os digitou. O cadastro que esperava o código
 * nesta aba sai também: uma conta entrou.
 */
export function useFinishSignIn(): (
  user: Pick<User, 'id' | 'roles'>,
  redirect: string,
) => Promise<void> {
  const joinGuestCart = useJoinGuestCart()
  return useCallback(
    async (user, redirect) => {
      forgetCheckoutOfOthers(user.id)
      forgetPendingSignUp()
      claimSavedShipping(user.id)
      // O admin não compra (`buyerOf`): o carrinho do aparelho fica como está, e nada é juntado.
      if (user.roles?.includes('admin')) {
        forgetGuestCartNote()
        return reloadTo(destinationFor(user, redirect))
      }
      const result = await joinGuestCart(user.id).catch(() => ({ status: 'failed' as const }))
      rememberJoinNotice(result)
      reloadTo(redirect)
    },
    [joinGuestCart],
  )
}
