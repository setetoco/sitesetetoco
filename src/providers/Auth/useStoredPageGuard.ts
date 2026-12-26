'use client'

import { type RefObject, useEffect, useRef } from 'react'

import {
  accountChanges,
  hidePage,
  isAccountChange,
  pageHidden,
  resumeSignOut,
  showPage,
  signOutRequest,
} from '@/components/Account/signOutRequest'
import { forgetStoredCheckout } from '@/components/Checkout/CheckoutState'
import type { User } from '@/payload-types'

import { onPageFree, pageBusy } from './pageBusy'

/** Quanto a página que voltou da memória espera o servidor dizer quem está logado. */
const CONFIRM_MS = 8_000
/** De quanto em quanto tempo a aba escondida confere se a saída pedida em outra terminou. */
const SIGN_OUT_CHECK_MS = 250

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
 * A página aberta que mostra uma conta também some quando uma conta entra ou sai em outra aba, e o servidor
 * diz quem ficou: a mesma, e ela reaparece; senão, recarrega, sem o checkout guardado nesta aba. Um
 * pagamento em envio ou a página do banco aberta terminam antes (`pageBusy`).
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
    const onHide = () => {
      stay += 1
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
      if (visitor) return accountChanges() === changes ? reappear() : location.reload()
      const now = stay
      const account = shown.current?.id
      const same = account !== undefined && (await currentAccount()) === account
      if (now !== stay) return
      if (same) reappear()
      else location.reload()
    }
    // A /logout aberta pelo roteador (o servidor leva a ela quem clica num link com o pedido aberto em
    // outra aba): a conta já saiu, e o Next ainda tem as telas dela na memória desta página. Sem `state`,
    // é um link com `#`, não outra tela.
    const onTraverse = ({ state }: PopStateEvent) => {
      if (resumeSignOut() || !state || !hadAccount.current || shown.current) return
      hidePage()
      location.reload()
    }
    let changedWhileBusy = false
    const onChange = async () => {
      if (shown.current === null) return
      changedWhileBusy = pageBusy()
      if (changedWhileBusy) return
      stay += 1
      const now = stay
      // Já escondida por um aviso anterior: o foco guardado é o de antes dele.
      if (!pageHidden()) focused = document.activeElement
      hidePage()
      // A outra aba conclui a própria saída: recarregar antes levaria esta também à /logout, e o pedido
      // daqui poderia chegar com a cliente já de volta à conta.
      while (signOutRequest()) {
        await new Promise((resolve) => setTimeout(resolve, SIGN_OUT_CHECK_MS))
        if (now !== stay) return
      }
      const account = shown.current?.id
      const current = await currentAccount()
      if (now !== stay) return
      if (account !== undefined && current === account) return reappear()
      if (current !== undefined) forgetStoredCheckout()
      location.reload()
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
      stopWaiting()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
      window.removeEventListener('popstate', onTraverse)
    }
  }, [confirmed])
}
