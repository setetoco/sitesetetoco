'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { usePathname } from 'next/navigation'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'

import { isCheckoutPath, isConfirmationPath } from '@/components/StoreChrome'
import { toast } from '@/components/ui/sonner'
import type { Cart } from '@/payload-types'

import {
  anotherCartSaved,
  hasGuestCart,
  leavePurchasedCart,
  PURCHASED_CART,
  redirectExit,
  samePage,
  takePurchasedCartNotice,
} from './purchasedCart'

type Watch = {
  /** O carrinho comprado sai nesta página, salvo se uma tela segura a saída (`hold`). */
  exits: boolean
  /** Ele está saindo: a página vai recarregar. */
  leaving: boolean
  /** Uma tela segura a saída; devolve a função que a solta. */
  hold: () => () => void
}

/** Sem o vigia acima (um teste de componente): nada sai. */
const WatchContext = createContext<Watch>({ exits: false, leaving: false, hold: () => () => {} })

/**
 * As páginas com formulário da conta e do pedido: recarregar apagaria o que o cliente
 * digitou (decisão do dono, 07/12/2026). Nelas o vigia espera; o carrinho sai na próxima.
 */
const FORM_PAGES: ReadonlySet<string> = new Set([
  '/login',
  '/create-account',
  '/forgot-password',
  '/reset-password',
  '/find-order',
  '/account',
])
/** Uma página com formulário: as de `FORM_PAGES` e tudo abaixo de `/account` (os endereços). */
export const isFormPage = (pathname: string) =>
  FORM_PAGES.has(pathname) || pathname.startsWith('/account/')

const subscribeNothing = () => () => {}

/**
 * O vigia do carrinho já comprado, um só para a loja inteira (montado com o provider do
 * plugin, `src/providers`). O carrinho de convidado do navegador já foi comprado
 * (`purchasedAt`, que o servidor grava ao criar o pedido)? Acontece quando a Confirmação não
 * chegou a ver o `pago` (o Pix pago no app do banco, a aba fechada). Então ele sai do
 * navegador (`leavePurchasedCart`) e o cliente recomeça de um carrinho vazio, com o aviso
 * "Este carrinho já foi comprado." uma vez, na carga nova:
 * - na Entrega e no Pagamento, o `/carrinho` abre;
 * - no resto da loja (home, busca, produto, `/carrinho`…), a mesma página recarrega: ninguém
 *   é tirado de onde está;
 * - na Confirmação, o vigia não age: ela mostra o pedido e tira o carrinho por conta própria
 *   (`forgetPurchasedCart`); agir aqui mandaria o cliente embora antes de ele ver o número;
 * - nas páginas com formulário (`FORM_PAGES`: login, criar conta…), também não: a recarga
 *   apagaria o que o cliente digitou; ele sai na próxima página.
 *
 * Enquanto a página sai, as telas mostram o esqueleto, nunca as linhas do carrinho comprado
 * (`usePurchasedCartLeaving`, pelo `useCartState`), e o "Adicionar" espera. Carrinho sem
 * `purchasedAt` nunca sai.
 *
 * Só o carrinho de convidado (com o segredo no navegador). O da conta volta pelo login a
 * cada carga, e a página recarregaria sem fim: fica como está (P-1316 em
 * `docs/02-planejamento/pendencias.md`).
 *
 * Uma tela pode segurar a saída (`usePurchasedCartExit`): o Pagamento, enquanto acompanha o
 * pagamento deste carrinho.
 */
export function PurchasedCartWatch({ children }: { children: ReactNode }) {
  const cart = useCart().cart as Cart | undefined
  const pathname = usePathname()
  // Lido no 1º desenho, antes dos efeitos: no dev, o StrictMode faz o plugin apagar as
  // chaves ao montar (e regravá-las quando a leitura do carrinho volta).
  const [guestAtLoad] = useState(hasGuestCart)
  const guestNow = useSyncExternalStore(subscribeNothing, hasGuestCart, () => false)
  // Quantas telas seguram a saída. O estado redesenha o vigia quando a última solta; a ref
  // vale no mesmo desenho em que a tela segura (o efeito dela roda antes do daqui).
  const holds = useRef(0)
  const [held, setHeld] = useState(false)
  const hold = useCallback(() => {
    holds.current += 1
    setHeld(true)
    return () => {
      holds.current -= 1
      setHeld(holds.current > 0)
    }
  }, [])

  const purchasedID = cart?.purchasedAt ? cart.id : undefined
  const exits =
    purchasedID !== undefined &&
    (guestAtLoad || guestNow) &&
    !isConfirmationPath(pathname) &&
    !isFormPage(pathname)
  const leaving = exits && !held

  // A carga nova, depois da saída: o aviso, uma vez (a leitura apaga a marca). Antes do
  // efeito da saída: a marca que ele grava é para a carga seguinte, nunca para esta.
  useEffect(() => {
    if (takePurchasedCartNotice()) toast.error(PURCHASED_CART)
  }, [])

  // A saída já pedida (o carrinho e para onde a carga nova vai): ela é uma só. Se o cliente
  // navega pela loja antes de a recarga acontecer (o link do Next troca o endereço), só o
  // destino da recarga muda; senão ele voltaria à página de antes.
  const left = useRef<{ cart: Cart['id']; url: string } | undefined>(undefined)
  useEffect(() => {
    const asked = left.current
    // Uma página com formulário não pede saída, mas segue a que já foi pedida (a carga nova
    // ainda não chegou, nada foi digitado nela); senão o cliente voltaria à página de antes.
    const following = asked !== undefined && asked.cart === purchasedID && isFormPage(pathname)
    if ((!leaving && !following) || holds.current > 0) return
    const url = isCheckoutPath(pathname) ? '/carrinho' : samePage()
    if (asked?.cart === purchasedID) {
      if (asked.url !== url) {
        asked.url = url
        redirectExit(url)
      }
      return
    }
    const leave = () => {
      // Sem carga nova pedida (as chaves não saíram), nada a seguir depois.
      if (leavePurchasedCart(purchasedID, url)) left.current = { cart: purchasedID, url }
    }
    if (!anotherCartSaved(purchasedID)) {
      leave()
      return
    }
    // A chave é de outro carrinho… ou é a antiga, e o plugin ainda não gravou a deste: o
    // efeito dele (acima na árvore) roda depois deste. Confere de novo depois dos efeitos
    // deste desenho, para não recarregar a página à toa (o carrinho de convidado de antes
    // do login, com o da conta já comprado).
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) leave()
    })
    return () => {
      cancelled = true
    }
  }, [leaving, purchasedID, pathname])

  const watch = useMemo(() => ({ exits, leaving, hold }), [exits, leaving, hold])
  return <WatchContext value={watch}>{children}</WatchContext>
}

/**
 * O carrinho comprado está saindo desta página (`PurchasedCartWatch`)? Quem desenha o
 * carrinho mostra o esqueleto enquanto isso.
 */
export function usePurchasedCartLeaving(): boolean {
  return use(WatchContext).leaving
}

/**
 * Para a tela que pode segurar a saída do carrinho comprado: com `hold`, o vigia espera (a
 * tela acompanha o pagamento deste carrinho e vai levar o cliente à Confirmação). Devolve
 * `true` quando o carrinho está saindo, já pelo `hold` deste desenho.
 */
export function usePurchasedCartExit(hold: boolean): boolean {
  const watch = use(WatchContext)
  const holdExit = watch.hold
  useEffect(() => {
    if (hold) return holdExit()
  }, [hold, holdExit])
  return watch.exits && !hold
}
