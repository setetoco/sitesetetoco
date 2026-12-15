'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

import { toast } from '@/components/ui/sonner'
import { useAuth } from '@/providers/Auth'

import { isFormPage } from './PurchasedCartWatch'
import {
  noticeOf,
  reloadTo,
  rememberJoinNotice,
  retryPendingJoins,
  takeJoinNotice,
} from './useJoinGuestCart'

/** Textos para a cliente (lote da parte 3, para o dono). */
export const JOIN_NOTICES = {
  joined: 'Os itens que você escolheu antes de entrar foram para o carrinho da sua conta.',
  adjusted:
    'Os itens que você escolheu antes de entrar foram para o carrinho da sua conta. Alguns ficaram com menos unidades ou de fora, por falta de estoque.',
  refused:
    'Os itens que você escolheu antes de entrar não foram para o carrinho da sua conta, porque já há um pagamento registrado para eles.',
  failed:
    'Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar. Vamos tentar de novo.',
} as const

function show(notice: keyof typeof JOIN_NOTICES) {
  if (notice === 'joined') toast.success(JOIN_NOTICES.joined)
  else toast.error(JOIN_NOTICES[notice])
}

/**
 * O vigia da junção do carrinho, montado uma vez na loja (dentro do provider do carrinho):
 * - a página que abre depois do login mostra o aviso da junção (`rememberJoinNotice`), uma vez;
 * - a loja aberta já com a conta (a 1ª leitura da sessão), fora do checkout e das páginas com
 *   formulário (a 1ª página da carga que não é uma delas), tenta de novo as junções que falharam
 *   (P-1163), uma vez por carga (depois do aviso de falha da entrada, a partir da página
 *   seguinte da mesma carga); a que entra abre a página de novo, com o aviso. A que falha de novo fica quieta (o aviso de falha já foi
 *   dado no login) e segue guardada.
 */
export function CartJoinWatch() {
  const { user } = useAuth()
  const tried = useRef(false)
  /** A página logo depois de uma entrada cuja junção falhou: outra página da carga tenta. */
  const failedOn = useRef<string | null>(null)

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
  // Muda na navegação dentro da loja (o provider não monta de novo): a próxima página tenta.
  const page = usePathname()
  useEffect(() => {
    if (!known || tried.current) return
    // A loja abriu sem conta: quem entrar depois junta pela entrada (`useFinishSignIn`).
    if (userID === undefined) {
      tried.current = true
      return
    }
    // No checkout, juntar mudaria o que está sendo comprado; numa página com formulário, abrir de
    // novo apagaria o que foi digitado. Fica para a próxima página.
    const { pathname, search } = window.location
    if (pathname === failedOn.current || pathname.startsWith('/checkout') || isFormPage(pathname))
      return
    tried.current = true
    void retryPendingJoins(userID).then((result) => {
      const notice = noticeOf(result)
      if (!notice || notice === 'failed') return
      if (result.status !== 'joined') return show(notice)
      // O provider do carrinho não troca de carrinho sozinho (a conta pode nem ter um aberto
      // antes): a mesma página abre de novo, inteira, e mostra o aviso.
      rememberJoinNotice(result)
      reloadTo(pathname + search)
    })
  }, [known, userID, page])

  return null
}
