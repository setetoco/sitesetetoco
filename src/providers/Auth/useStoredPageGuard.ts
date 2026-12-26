'use client'

import { type RefObject, useEffect, useRef } from 'react'

import {
  accountChanges,
  hidePage,
  isAccountChange,
  pageHidden,
  resumeSignOut,
  showPage,
  SIGN_OUT_TIMEOUT_MS,
  signOutRequest,
} from '@/components/Account/signOutRequest'
import { forgetCheckoutOfOthers, forgetStoredCheckout } from '@/components/Checkout/CheckoutState'
import { confirmationPath } from '@/components/Checkout/openConfirmation'
import type { User } from '@/payload-types'

import { onPageFree, pageBusy, watchedPurchase } from './pageBusy'

/** Quanto a página que voltou da memória espera o servidor dizer quem está logado. */
const CONFIRM_MS = 8_000
/** De quanto em quanto tempo a aba escondida confere se a saída pedida em outra terminou. */
const SIGN_OUT_CHECK_MS = 250
/** Até quando: o prazo da saída e uma folga. Depois, a outra aba fechou no meio, e esta a conclui. */
const SIGN_OUT_WAIT_MS = SIGN_OUT_TIMEOUT_MS + 1_000
/** A troca de página que não saiu (cancelada com Esc) é pedida de novo: escondida, não pode ficar. */
const LEAVE_AGAIN_MS = 30_000

/** A conta de agora, segundo o servidor; `null` sem conta, `undefined` na dúvida (falha, limite, demora). */
async function currentAccount(): Promise<User['id'] | null | undefined> {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), CONFIRM_MS)
  try {
    const res = await fetch('/api/users/me', {
      cache: 'no-store',
      credentials: 'include',
      signal: controller.signal,
    })
    return res.ok ? (((await res.json()) as { user?: User | null }).user?.id ?? null) : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(deadline)
  }
}

/**
 * O "Voltar" não mostra a conta de quem saiu. O navegador guarda a página inteira na memória (bfcache)
 * e a devolve como estava, sem carregar nada. Por isso toda página se esconde ao ser deixada, antes de
 * ser guardada: na volta, nem o 1º quadro a mostra. Aí:
 * - mostrou uma conta, ou não sabe quem está logado (`confirmed`): o servidor diz quem é; a mesma conta,
 *   e ela reaparece como estava; senão, ou na dúvida, recarrega ainda escondida;
 * - é de uma visitante: reaparece na hora, sem rede, se nenhuma conta entrou nem saiu depois dela
 *   (`accountChanges`); senão, recarrega: o carrinho e o CEP dela passaram à conta que entrou.
 *
 * Com o pedido de sair aberto, a página não reaparece: vai terminar a saída (`resumeSignOut`).
 *
 * A página aberta que mostra uma conta, ou não sabe quem está logado, também some quando uma conta entra ou
 * sai em outra aba, e o servidor diz quem ficou: a mesma, e ela reaparece; senão, recarrega, sem o checkout
 * que outra conta guardou nesta aba. Se a tela acompanha um pagamento, abre a Confirmação dele, que pede o
 * login e volta à compra (`watchedPurchase`). Um pagamento em envio ou a página do banco aberta terminam
 * antes (`pageBusy`).
 */
export function useStoredPageGuard(
  user: User | null | undefined,
  confirmed: RefObject<boolean>,
): void {
  const shown = useRef(user)
  // Fica `true` depois de sair: o Next ainda tem, nesta página, as telas da conta na memória.
  const hadAccount = useRef(false)
  useEffect(() => {
    shown.current = user
    if (user) hadAccount.current = true
  }, [user])

  useEffect(() => {
    // Cada ida à memória; a resposta de uma volta anterior não vale mais.
    let stay = 0
    let visitor = false
    let changes: string | null = null
    let focused: Element | null = null
    let again: ReturnType<typeof setTimeout> | undefined
    const leave = (path?: string) => {
      const go = (wait: number) => {
        // Cada vez mais espaçado: numa internet muito lenta, pedir de novo recomeça a carga.
        again = setTimeout(() => go(wait * 2), wait)
        if (path) location.replace(path)
        else location.reload()
      }
      clearTimeout(again)
      go(LEAVE_AGAIN_MS)
    }
    const onHide = () => {
      stay += 1
      clearTimeout(again)
      // `undefined`: a resposta chegou, e o React ainda não desenhou a conta. Já escondida: ia terminar a
      // saída e não foi; também não pode voltar em branco.
      visitor = confirmed.current && shown.current === null && !hadAccount.current && !pageHidden()
      changes = accountChanges()
      focused = document.activeElement
      hidePage()
    }
    const reappear = () => {
      showPage()
      // Escondida, a página perdeu o foco: volta para onde estava.
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
    }
    const onShow = async ({ persisted }: PageTransitionEvent) => {
      // Escondida e mostrada de novo sem dizer que veio da memória: nunca fica em branco.
      if ((!persisted && !pageHidden()) || resumeSignOut()) return
      if (visitor) return accountChanges() === changes ? reappear() : leave()
      const now = stay
      const account = shown.current?.id
      const same = account !== undefined && (await currentAccount()) === account
      if (now !== stay) return
      if (same) reappear()
      else leave()
    }
    // A /logout aberta pelo roteador (o servidor leva a ela quem clica num link com o pedido aberto em
    // outra aba): a conta já saiu, e o Next ainda tem as telas dela na memória desta página. Sem `state`,
    // é um link com `#`, não outra tela.
    const onTraverse = ({ state }: PopStateEvent) => {
      if (resumeSignOut() || !state || !hadAccount.current || shown.current) return
      hidePage()
      leave()
    }
    let changedWhileBusy = false
    const onChange = async () => {
      // Visitante só com a resposta do servidor. Sem ela (`confirmed`), a página pode ter vindo dele com os
      // dados da conta.
      if (confirmed.current && shown.current === null) return
      changedWhileBusy = pageBusy()
      if (changedWhileBusy) return
      stay += 1
      const now = stay
      // Já escondida por um aviso anterior: o foco guardado é o de antes dele.
      if (!pageHidden()) focused = document.activeElement
      hidePage()
      // A outra aba conclui a própria saída: recarregar antes levaria esta também à /logout, e o pedido
      // daqui poderia chegar com a cliente já de volta à conta.
      const until = Date.now() + SIGN_OUT_WAIT_MS
      while (signOutRequest()) {
        if (Date.now() >= until) {
          if (resumeSignOut()) return
          break
        }
        await new Promise((resolve) => setTimeout(resolve, SIGN_OUT_CHECK_MS))
        if (now !== stay) return
      }
      const account = shown.current?.id
      const current = await currentAccount()
      if (now !== stay) return
      if (account !== undefined && current === account) return reappear()
      // Sem saber de quem era a página, a conta de agora só fica com o que ela mesma digitou.
      if (current != null && account === undefined) forgetCheckoutOfOthers(current)
      else if (current !== undefined) forgetStoredCheckout()
      const purchase = current === null ? watchedPurchase() : undefined
      leave(purchase && confirmationPath(purchase))
    }
    const onStorage = (event: StorageEvent) => {
      if (isAccountChange(event)) void onChange()
    }
    const stopWaiting = onPageFree(() => {
      if (changedWhileBusy) void onChange()
    })
    resumeSignOut()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onShow)
    window.addEventListener('popstate', onTraverse)
    return () => {
      clearTimeout(again)
      stopWaiting()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
      window.removeEventListener('popstate', onTraverse)
    }
  }, [confirmed])
}
