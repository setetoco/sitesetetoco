'use client'

import { type RefObject, useEffect, useRef } from 'react'

import {
  accountChanges,
  hidePage,
  isAccountChange,
  lastSignOut,
  LOGOUT_PATH,
  pageHidden,
  resumeSignOut,
  showPage,
  SIGN_OUT_TIMEOUT_MS,
  signOutRequest,
} from '@/components/Account/signOutRequest'
import { confirmationPath } from '@/components/Checkout/openConfirmation'
import type { User } from '@/payload-types'

import { onPageFree, pageBusy, watchedPurchase } from './pageBusy'
import { onPageOwner, pageOwner } from './PageOwner'
import { forgetDataOfOthers, noteSignOutSeen } from './storedData'

/** Quanto a página que voltou da memória espera o servidor dizer quem está logado. */
const CONFIRM_MS = 8_000
/** Sem saber de quem é a página, a 1ª espera antes de perguntar de novo; dobra até o teto. */
const LEARN_MS = 5_000
const LEARN_MAX_MS = 30_000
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
 * - tem dados de uma conta, ou não se sabe de quem são (`owner`): o servidor diz quem está logado; a mesma
 *   conta, e ela reaparece como estava; senão, ou na dúvida, recarrega ainda escondida;
 * - é de uma visitante: reaparece na hora, sem rede, se nenhuma conta entrou nem saiu depois dela
 *   (`accountChanges`); senão, recarrega: o carrinho e o CEP dela passaram à conta que entrou.
 *
 * Com o pedido de sair aberto, a página não reaparece: vai terminar a saída (`resumeSignOut`).
 *
 * A página aberta com dados de uma conta, ou sem saber de quem são, também some quando uma conta entra ou
 * sai em outra aba, e o servidor diz quem ficou: a mesma, e ela reaparece; senão, recarrega, sem o checkout
 * que outra conta guardou nesta aba. Se a tela acompanha um pagamento, abre a Confirmação dele, que pede o
 * login e volta à compra (`watchedPurchase`). Um pagamento em envio ou a página do banco aberta terminam
 * antes (`pageBusy`).
 *
 * A de uma visitante segue aberta quando uma conta entra em outra aba, com o que foi digitado; mas o carrinho
 * e o CEP dela passaram à conta, e um link a leva às telas da conta: daí em diante, a página é dessa conta.
 *
 * A tela que o servidor montou para uma conta (`PageOwner`) some e recarrega se a página é de outra, ou de
 * uma visitante.
 */
export function useStoredPageGuard(
  user: User | null | undefined,
  owner: RefObject<User['id'] | null | undefined>,
): void {
  const shown = useRef(user)
  const checkOwner = useRef(() => {})
  // Fica `true` depois de sair: o Next ainda tem, nesta página, as telas da conta na memória.
  const hadAccount = useRef(false)
  useEffect(() => {
    shown.current = user
    if (user) hadAccount.current = true
    // O servidor acabou de dizer quem está logado.
    checkOwner.current()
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
    const isVisitor = () => owner.current === null
    /** A conta que pode ver a página como está; a da sessão que caiu, não: a tela já pede o login. */
    const viewer = () =>
      hadAccount.current && !shown.current ? null : (pageOwner() ?? owner.current ?? null)
    const check = () => {
      const served = pageOwner()
      if (served === undefined || owner.current === served) return
      // Quem não saiu não pode perder a página por causa da internet: ela segue à vista até a resposta.
      if (owner.current === undefined) return learnLater(LEARN_MS)
      hidePage()
      leave()
    }
    let learning: ReturnType<typeof setTimeout> | undefined
    const learnLater = (wait: number) => {
      clearTimeout(learning)
      learning = setTimeout(() => {
        if (owner.current === undefined) void learnOwner(Math.min(wait * 2, LEARN_MAX_MS))
      }, wait)
    }
    /** Pergunta de quem é a página até o servidor dizer. */
    const learnOwner = async (wait: number) => {
      const now = stay
      const current = await currentAccount()
      // Outro aviso, ou quem entrou nesta aba enquanto isso, já cuida dela.
      if (now !== stay || owner.current !== undefined) return
      if (current === undefined) return learnLater(wait)
      owner.current = current
      check()
    }
    checkOwner.current = check
    const onHide = () => {
      stay += 1
      clearTimeout(again)
      // Já escondida: ia terminar a saída e não foi; também não pode voltar em branco.
      visitor = isVisitor() && !hadAccount.current && !pageHidden()
      changes = accountChanges()
      focused = document.activeElement
      hidePage()
    }
    const reappear = () => {
      showPage()
      // Escondida, a página perdeu o foco: volta para onde estava.
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
    }
    /** O servidor confirmou a conta da página: a saída que houve já passou, e o que ela guardou fica. */
    const reappearFor = (account: User['id'], last: string) => {
      owner.current = account
      forgetDataOfOthers(account, last)
      noteSignOutSeen(last)
      reappear()
    }
    const onShow = async ({ persisted }: PageTransitionEvent) => {
      // Escondida e mostrada de novo sem dizer que veio da memória: nunca fica em branco.
      if ((!persisted && !pageHidden()) || resumeSignOut()) return
      if (visitor) return accountChanges() === changes ? reappear() : leave()
      const now = stay
      const account = viewer()
      const last = lastSignOut()
      const same = account !== null && (await currentAccount()) === account
      if (now !== stay) return
      if (same) reappearFor(account, last)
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
    /** Uma conta entrou em outra aba, com esta de uma visitante. Até a resposta, não se sabe de quem é. */
    const passToAccount = () => {
      owner.current = undefined
      stay += 1
      return learnOwner(LEARN_MS)
    }
    let changedWhileBusy = false
    const onChange = async () => {
      // Já escondida por um aviso anterior: quem a mostra de novo, ou recarrega, é o caminho de baixo.
      if (isVisitor() && !pageHidden()) return passToAccount()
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
      const account = viewer()
      const last = lastSignOut()
      const current = await currentAccount()
      if (now !== stay) return
      if (account !== null && current === account) return reappearFor(account, last)
      if (current !== undefined) forgetDataOfOthers(current, last)
      if (current !== null) return leave()
      const purchase = watchedPurchase()
      // A /logout recarregada perguntaria "Quer sair?" a quem já saiu.
      const home = location.pathname === LOGOUT_PATH ? '/' : undefined
      leave(purchase ? confirmationPath(purchase) : home)
    }
    const onStorage = (event: StorageEvent) => {
      if (isAccountChange(event)) void onChange()
    }
    const stopWaiting = onPageFree(() => {
      if (changedWhileBusy) void onChange()
    })
    const stopWatching = onPageOwner(check)
    // A tela que veio com a página já se anunciou, antes de haver quem ouvisse.
    check()
    resumeSignOut()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onShow)
    window.addEventListener('popstate', onTraverse)
    return () => {
      clearTimeout(again)
      clearTimeout(learning)
      stopWaiting()
      stopWatching()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
      window.removeEventListener('popstate', onTraverse)
    }
  }, [owner])
}
