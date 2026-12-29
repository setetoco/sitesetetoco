'use client'

import { useCart, useEcommerce } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useRef } from 'react'

import { forgetPendingJoins } from '@/components/Cart/useJoinGuestCart'
import { forgetSavedShipping } from '@/components/Cart/useShippingQuote'
import { forgetStoredCheckout } from '@/components/Checkout/CheckoutState'
import { useAuth } from '@/providers/Auth'

import { forgetPendingSignUp } from './pendingSignUp'
import {
  forgetSignOut,
  markSignOut,
  noteAccountChange,
  openLogout,
  postSignOut,
  signOutRequest,
} from './signOutRequest'

/** O que é da pessoa sai deste aparelho, menos o carrinho, que é do provider do plugin. */
function forgetDeviceData() {
  forgetStoredCheckout()
  forgetSavedShipping()
  forgetPendingJoins()
  forgetPendingSignUp()
}

/**
 * O "Sair" dos menus. Já pede a saída ao servidor, para o "Voltar" apertado logo depois não achar a
 * conta aberta, e já tira os dados do aparelho: a aba pode fechar antes de a /logout abrir. Ela pede de
 * novo e diz o que houve. Numa carga nova, nunca pelo roteador: ele guarda na memória as telas da conta
 * e as mostraria no "Voltar" (a documentação do Next só promete que o `router.refresh()` esquece a tela
 * aberta).
 */
export function requestSignOut(): void {
  markSignOut('conta')
  noteAccountChange({ left: true })
  forgetDeviceData()
  postSignOut({ early: true }).catch(() => {
    // Sem resposta: a /logout pede de novo, com "Tentar de novo" se falhar.
  })
  openLogout()
}

/**
 * A falha espera isto para fechar o pedido, e só o fecha se a página não está saindo (`beforeunload`; o
 * iPhone não o tem, e aí vale só a espera): quem aperta "Voltar" cancela o pedido no ar, o que também
 * chega como falha. O pedido fica aberto, e a saída se conclui na outra página.
 */
const FAILED_CLOSES_MS = 500

/**
 * Sai da conta (P-1143). Saiu (`signedOut`), ou a tela ainda mostrava a conta (a sessão venceu
 * sozinha ou saiu noutra aba: `alreadyOut` com `user`): o que é da pessoa sai deste aparelho,
 * para quem usar o navegador depois: o carrinho e os endereços do provider do plugin
 * (`clearSession`, sem ir ao servidor: o carrinho da conta fica nela), os dados do checkout desta
 * aba, o CEP do frete e as junções do carrinho que falharam (o segredo do carrinho de
 * convidado). O visitante que abriu /logout (`alreadyOut` sem conta na tela) não perde o carrinho
 * dele. Rede ou servidor fora: lança, e a conta continua entrada; aqui nada sai do aparelho, mas o clique
 * no menu já tirou o que não é o carrinho (`requestSignOut`).
 *
 * O pedido do menu (`signOutRequest`) é sempre de quem tinha conta: o clique já pode tê-la tirado no
 * servidor, então `alreadyOut` aqui é a mesma saída, `signedOut`. O pedido fica aberto até a resposta
 * e fecha também na falha (`FAILED_CLOSES_MS`): ninguém fica preso na tela de saída.
 */
export function useSignOut(): () => Promise<'signedOut' | 'alreadyOut'> {
  const { logout, user } = useAuth()
  const { clearSession } = useEcommerce()
  const { cart } = useCart()
  // A conta que a tela mostra agora (a função vive mais que um render); `undefined`, ainda não se sabe.
  const shown = useRef(user)
  useEffect(() => {
    shown.current = user
  }, [user])
  // O pedido de quem tinha conta vale também para o "Tentar de novo", que já o encontra fechado.
  const asked = useRef(false)
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const leaving = useRef(false)
  useEffect(() => {
    const onLeave = () => {
      leaving.current = true
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [])
  // A página abriu agora: a leitura do carrinho da conta pode responder depois da saída.
  const left = useRef(false)
  useEffect(() => {
    if (left.current && cart) clearSession()
  }, [cart, clearSession])

  return useCallback(async () => {
    clearTimeout(closing.current)
    leaving.current = false
    const request = signOutRequest()
    const hadAccount = Boolean(shown.current)
    asked.current ||= request === 'conta'
    // Sem saber se havia conta: pode ser uma visitante, que não perde o carrinho dela.
    const unsure = shown.current === undefined || request === 'duvida'
    if (hadAccount || asked.current) markSignOut('conta')
    else if (unsure) markSignOut('duvida')
    try {
      const result = await logout()
      forgetSignOut()
      if (result === 'alreadyOut' && !hadAccount && !asked.current) {
        if (unsure) forgetDeviceData()
        return result
      }
      left.current = true
      clearSession()
      forgetDeviceData()
      return asked.current ? 'signedOut' : result
    } catch (error) {
      closing.current = setTimeout(() => {
        if (!leaving.current) forgetSignOut()
      }, FAILED_CLOSES_MS)
      throw error
    }
  }, [logout, clearSession])
}
