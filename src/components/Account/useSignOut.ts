'use client'

import { useEcommerce } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useRef } from 'react'

import { forgetPendingJoins } from '@/components/Cart/useJoinGuestCart'
import { forgetSavedShipping } from '@/components/Cart/useShippingQuote'
import { forgetStoredCheckout } from '@/components/Checkout/CheckoutState'
import { useAuth } from '@/providers/Auth'

/**
 * O pedido de sair feito pelo "Sair" do menu da conta (D-0052): na memória da aba, que outro site
 * não alcança. A tela /logout aberta com o pedido sai sozinha; sem ele (um link de fora, um
 * favorito), pergunta e sai só com o clique. Vale uma vez.
 */
let signOutRequested = false
export function requestSignOut() {
  signOutRequested = true
}
export function takeSignOutRequest(): boolean {
  const requested = signOutRequested
  signOutRequested = false
  return requested
}

/**
 * Sai da conta (P-1143). Saiu (`signedOut`), ou a tela ainda mostrava a conta (a sessão venceu
 * sozinha ou saiu noutra aba: `alreadyOut` com `user`): o que é da pessoa sai deste aparelho,
 * para quem usar o navegador depois: o carrinho e os endereços do provider do plugin
 * (`clearSession`, sem ir ao servidor: o carrinho da conta fica nela), os dados do checkout desta
 * aba, o CEP do frete e as junções do carrinho que falharam (o segredo do carrinho de
 * convidado). O visitante que abriu /logout (`alreadyOut` sem conta na tela) não perde o carrinho
 * dele. Rede ou servidor fora: lança, e nada sai (a conta continua entrada).
 */
export function useSignOut(): () => Promise<'signedOut' | 'alreadyOut'> {
  const { logout, user } = useAuth()
  const { clearSession } = useEcommerce()
  // A conta que a tela mostra agora (a função vive mais que um render).
  const shown = useRef(user)
  useEffect(() => {
    shown.current = user
  }, [user])
  return useCallback(async () => {
    const hadAccount = Boolean(shown.current)
    const result = await logout()
    if (result === 'signedOut' || hadAccount) {
      clearSession()
      forgetStoredCheckout()
      forgetSavedShipping()
      forgetPendingJoins()
    }
    return result
  }, [logout, clearSession])
}
