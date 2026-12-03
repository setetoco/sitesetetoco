'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Cart } from '@/payload-types'

/**
 * As chaves do carrinho no `localStorage` do plugin de e-commerce (a padrão,
 * `defaultLocalStorage.key`, com o id; e o segredo do carrinho de convidado; o projeto não
 * as muda).
 */
const CART_KEYS = ['cart', 'cart_secret'] as const

/** O navegador guarda um carrinho de convidado (o segredo dele)? `localStorage` bloqueado: não. */
export function hasGuestCart(): boolean {
  try {
    return localStorage.getItem('cart_secret') !== null
  } catch {
    return false
  }
}

/** O id do carrinho que o navegador guarda agora. Nenhum, ou `localStorage` bloqueado: `null`. */
function savedCartID(): string | null {
  try {
    return localStorage.getItem('cart')
  } catch {
    return null
  }
}

/**
 * Tira o carrinho `cartID` só deste navegador: o do banco fica, e o servidor não é chamado.
 * As chaves só saem se ainda são as dele. As abas dividem o `localStorage`: a aba que ainda
 * tem o carrinho comprado na memória não apaga o carrinho novo que outra aba montou.
 */
export function removeCartKeys(cartID: Cart['id']) {
  if (savedCartID() !== String(cartID)) return
  for (const key of CART_KEYS) {
    try {
      localStorage.removeItem(key)
    } catch {
      // bloqueado: não há o que apagar
    }
  }
}

/**
 * Abre `url` numa carga nova da página, depois de as chaves do carrinho `cartID` saírem
 * (`removeCartKeys`): o provider do plugin, que guarda o carrinho na memória e regrava as
 * chaves quando o id dele muda, começa sem ele. A leitura do carrinho que chegar antes de a
 * página sair regravaria as chaves: elas saem de novo ao sair (também só se forem as dele).
 */
export function loadWithoutCart(url: string, cartID: Cart['id']) {
  window.addEventListener('pagehide', () => removeCartKeys(cartID), { once: true })
  location.replace(url)
}

/** O aviso do carrinho já comprado: o mesmo texto do servidor (`PURCHASED`, `amount.ts`). */
export const PURCHASED_CART = 'Este carrinho já foi comprado.'

/** A marca do aviso a mostrar no `/carrinho` depois da carga nova (some ao fechar a aba). */
const NOTICE_KEY = 'cart_purchased_notice'

/**
 * O `/carrinho` deve avisar que o carrinho já foi comprado? Vale uma vez: a leitura apaga a
 * marca. `sessionStorage` bloqueado: não.
 */
export function takePurchasedCartNotice(): boolean {
  try {
    const noticed = sessionStorage.getItem(NOTICE_KEY) !== null
    if (noticed) sessionStorage.removeItem(NOTICE_KEY)
    return noticed
  } catch {
    return false
  }
}

/**
 * O carrinho de convidado `cartID`, já comprado, sai deste navegador e o `/carrinho` abre
 * numa carga nova, vazio, com o aviso marcado (`sessionStorage` bloqueado: sai do mesmo
 * jeito, só sem o aviso).
 *
 * O navegador já guarda outro carrinho (montado noutra aba depois de o comprado sair de lá):
 * nada sai e nada é avisado; a página só recarrega, para mostrar o carrinho atual no lugar
 * do comprado que esta aba tinha na memória. Sem chave nenhuma não é "outro carrinho": é o
 * comprado, que já saiu (noutra aba) ou cujas chaves o plugin ainda vai regravar (no dev, o
 * StrictMode as apaga ao montar; a saída da página as tira).
 */
function leavePurchasedCart(cartID: Cart['id']) {
  const saved = savedCartID()
  if (saved !== null && saved !== String(cartID)) {
    // Sem a âncora: com ela, o navegador só rolaria até lá.
    loadWithoutCart(location.pathname + location.search, cartID)
    return
  }
  try {
    sessionStorage.setItem(NOTICE_KEY, '1')
  } catch {
    // bloqueado: o carrinho sai sem o aviso
  }
  removeCartKeys(cartID)
  loadWithoutCart('/carrinho', cartID)
}

const subscribeNothing = () => () => {}

/**
 * O carrinho do navegador já foi comprado (`purchasedAt`, que o servidor grava ao criar o
 * pedido)? Acontece quando a Confirmação não chegou a ver o `pago` (o Pix pago no app do
 * banco, a aba fechada). Então ele sai do navegador (`leavePurchasedCart`) e o cliente
 * recomeça de um carrinho vazio. Devolve `true` enquanto a página sai: quem usa mostra o
 * esqueleto, nunca as linhas do carrinho comprado. Carrinho sem `purchasedAt` nunca sai.
 *
 * Só o carrinho de convidado (com o segredo no navegador). O da conta volta pelo login a
 * cada carga, e a página recarregaria sem fim: fica como está (`false`; nota da etapa 13
 * em `docs/roadmap.md`).
 *
 * `hold` segura a saída: a tela acompanha o pagamento deste carrinho e vai levar o cliente
 * à Confirmação, que mostra o pedido e tira o carrinho de lá (`useCheckoutGuard`).
 */
export function usePurchasedCartExit(cart: Cart | undefined, hold = false): boolean {
  // Lido no 1º desenho, antes dos efeitos: no dev, o StrictMode faz o plugin apagar as
  // chaves ao montar (e regravá-las quando a leitura do carrinho volta).
  const [guestAtLoad] = useState(hasGuestCart)
  const guestNow = useSyncExternalStore(subscribeNothing, hasGuestCart, () => false)
  const purchasedID = cart?.purchasedAt ? cart.id : undefined
  const leaving = !hold && purchasedID !== undefined && (guestAtLoad || guestNow)

  useEffect(() => {
    if (leaving) leavePurchasedCart(purchasedID)
  }, [leaving, purchasedID])

  return leaving
}
