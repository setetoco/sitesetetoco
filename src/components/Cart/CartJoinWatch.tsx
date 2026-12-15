'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useEffect, useRef } from 'react'

import { toast } from '@/components/ui/sonner'
import { useAuth } from '@/providers/Auth'

import { noticeOf, retryPendingJoins, takeJoinNotice } from './useJoinGuestCart'

/** Textos para a cliente (lote da parte 3, para o dono). */
export const JOIN_NOTICES = {
  joined: 'Juntamos o carrinho deste aparelho ao da sua conta.',
  adjusted:
    'Juntamos o carrinho deste aparelho ao da sua conta. Alguns itens entraram com menos unidades ou ficaram de fora, por falta de estoque.',
  refused:
    'O carrinho deste aparelho tem um pagamento registrado e não foi juntado ao da sua conta.',
  failed:
    'Não conseguimos juntar o carrinho deste aparelho ao da sua conta agora. Vamos tentar de novo.',
} as const

function show(notice: keyof typeof JOIN_NOTICES) {
  if (notice === 'joined') toast.success(JOIN_NOTICES.joined)
  else toast.error(JOIN_NOTICES[notice])
}

/**
 * O vigia da junção do carrinho, montado uma vez na loja (dentro do provider do carrinho):
 * - a página que abre depois do login mostra o aviso da junção (`rememberJoinNotice`), uma vez;
 * - a loja aberta já com a conta (a 1ª leitura da sessão) tenta de novo as junções que falharam
 *   (P-1163), uma vez por carga, e relê o carrinho da conta quando alguma entra. A que falha de novo fica quieta (o
 *   aviso de falha já foi dado no login) e segue guardada.
 */
export function CartJoinWatch() {
  const { user } = useAuth()
  const { refreshCart } = useCart()
  const tried = useRef(false)

  useEffect(() => {
    const notice = takeJoinNotice()
    if (!notice) return
    show(notice)
    // A página logo depois da entrada: a junção acabou de rodar. Tentar de novo aqui daria um 2º
    // aviso, contrário ao 1º; a próxima carga tenta.
    tried.current = true
  }, [])

  const known = user !== undefined
  const userID = user?.id
  useEffect(() => {
    if (!known || tried.current) return
    tried.current = true
    // A loja abriu sem conta: quem entrar depois junta pela entrada (`useFinishSignIn`).
    if (userID === undefined) return
    void retryPendingJoins(userID).then(async (result) => {
      const notice = noticeOf(result)
      if (!notice || notice === 'failed') return
      if (result.status === 'joined') await refreshCart().catch(() => undefined)
      show(notice)
    })
  }, [known, userID, refreshCart])

  return null
}
