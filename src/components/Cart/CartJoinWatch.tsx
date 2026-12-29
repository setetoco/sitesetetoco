'use client'

import { useEcommerce } from '@payloadcms/plugin-ecommerce/client/react'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

import { toast } from '@/components/ui/sonner'
import { useAuth } from '@/providers/Auth'

import { isFormPage } from './PurchasedCartWatch'
import {
  forgetGuestCartNote,
  notedGuestCart,
  noticeOf,
  reloadTo,
  rememberJoinNotice,
  resumeGuestJoin,
  retryPendingJoins,
  takeJoinNotice,
} from './useJoinGuestCart'

/** Textos para a cliente (aprovados pelo dono: D-0052). */
export const JOIN_NOTICES = {
  joined: 'Os itens que você escolheu antes de entrar foram para o carrinho da sua conta.',
  adjusted:
    'Os itens que você escolheu antes de entrar foram para o carrinho da sua conta. Alguns ficaram com menos unidades ou de fora, por falta de estoque.',
  refused:
    'Os itens que você escolheu antes de entrar não foram para o carrinho da sua conta, porque já há um pagamento registrado para eles.',
  failed:
    'Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar. Vamos tentar de novo.',
} as const

/** O aviso de falha já foi dado nesta carga da página. */
let failedSaid = false

function show(notice: keyof typeof JOIN_NOTICES) {
  if (notice === 'failed') failedSaid = true
  if (notice === 'joined') toast.success(JOIN_NOTICES.joined)
  else toast.error(JOIN_NOTICES[notice])
}

/**
 * O aviso de falha da junção, uma vez por carga: o checkout que tentou de novo e não conseguiu
 * (`useGuestCartResume`) não repete o que a página logo depois da entrada acabou de dizer.
 */
export function sayJoinFailedOnce(): void {
  if (!failedSaid) show('failed')
}

/**
 * Abre de novo a página em que ela está quando a junção conclui (lida nessa hora: a resposta pode
 * chegar com ela já em outra página da loja, e a de antes a levaria de volta).
 */
const reloadHere = () => reloadTo(window.location.pathname + window.location.search)

/** Só para os testes: cada um é uma carga nova da página. */
export function resetJoinFailedSaid(): void {
  failedSaid = false
}

/**
 * O vigia da junção do carrinho, montado uma vez na loja (dentro do provider do carrinho):
 * - a página que abre depois do login mostra o aviso da junção (`rememberJoinNotice`), uma vez;
 * - a loja aberta já com a conta (a 1ª leitura da sessão), fora do checkout e das páginas com
 *   formulário (a 1ª página da carga que não é uma delas), tenta de novo as junções que falharam
 *   (P-1163), uma vez por carga (depois do aviso de falha da entrada, a partir da página
 *   seguinte da mesma carga); a que entra abre a página de novo, com o aviso. A que falha de novo fica quieta (o aviso de falha já foi
 *   dado no login) e segue guardada;
 * - na mesma tentativa entra o carrinho de convidado anotado antes do login (`noteGuestCart`),
 *   que a entrada não chegou a juntar porque a página recarregou ou fechou: concluída a junção, o
 *   aparelho esquece o carrinho dele (pode ser ainda o de convidado) e a página abre de novo. No
 *   checkout, quem retoma é a guarda, antes de a etapa abrir (`useGuestCartResume`). A que falha
 *   avisa (a entrada não chegou a avisar), e a próxima carga tenta de novo;
 * - a resposta que chega com ela já numa página com formulário não abre a página de novo ali
 *   (apagaria o que foi digitado): a carga nova fica para a página seguinte.
 */
export function CartJoinWatch() {
  const { user } = useAuth()
  const { clearSession } = useEcommerce()
  const tried = useRef(false)
  /** A página logo depois de uma entrada cuja junção falhou: outra página da carga tenta. */
  const failedOn = useRef<string | null>(null)
  /** A junção concluiu numa página com formulário: a carga nova espera a página seguinte. */
  const reloadDue = useRef(false)

  useEffect(() => {
    const notice = takeJoinNotice()
    if (!notice) return
    show(notice)
    // A página logo depois da entrada: a junção acabou de rodar. Tentar de novo aqui daria um 2º
    // aviso, contrário ao 1º. Se ela falhou, a próxima página desta carga tenta (o checkout
    // leva ao /carrinho sem recarregar: sem isso, o carrinho do aparelho só voltaria na próxima
    // carga); se não, a próxima carga.
    if (notice === 'failed') failedOn.current = window.location.pathname
    else tried.current = true
  }, [])

  const known = user !== undefined
  const userID = user?.id
  const admin = Boolean(user?.roles?.includes('admin'))
  // Muda na navegação dentro da loja (o provider não monta de novo): a próxima página tenta.
  const page = usePathname()
  useEffect(() => {
    if (reloadDue.current && !isFormPage(window.location.pathname)) {
      reloadDue.current = false
      return reloadHere()
    }
    if (!known || tried.current) return
    // A loja abriu sem conta: quem entrar depois junta pela entrada (`useFinishSignIn`).
    if (userID === undefined) {
      tried.current = true
      return
    }
    // No checkout, juntar com a etapa aberta mudaria o que está sendo comprado (lá a guarda junta
    // antes de abrir: `useGuestCartResume`); numa página com formulário, abrir de novo apagaria o
    // que foi digitado. Fica para a próxima página.
    const { pathname } = window.location
    if (pathname === failedOn.current || pathname.startsWith('/checkout') || isFormPage(pathname))
      return
    tried.current = true
    const reloadWhenSafe = () => {
      if (isFormPage(window.location.pathname)) reloadDue.current = true
      else reloadHere()
    }
    const noted = notedGuestCart()
    // O admin não compra (`buyerOf`): o carrinho do aparelho fica como está, e nada é retomado.
    if (noted && admin) forgetGuestCartNote()
    else if (noted) {
      void resumeGuestJoin(userID, noted).then((result) => {
        if (result.status === 'failed') return sayJoinFailedOnce()
        // Como na entrada: o carrinho do aparelho sai (juntado, recusado ou já sem existir), e a
        // carga nova lê o da conta.
        clearSession()
        rememberJoinNotice(result.notice)
        reloadWhenSafe()
      })
      return
    }
    void retryPendingJoins(userID).then((result) => {
      const notice = noticeOf(result)
      if (!notice || notice === 'failed') return
      if (result.status !== 'joined') return show(notice)
      // O provider do carrinho não troca de carrinho sozinho (a conta pode nem ter um aberto
      // antes): a mesma página abre de novo, inteira, e mostra o aviso.
      rememberJoinNotice(result)
      reloadWhenSafe()
    })
  }, [known, userID, admin, page, clearSession])

  return null
}
