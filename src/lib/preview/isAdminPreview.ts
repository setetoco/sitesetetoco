import configPromise from '@payload-config'
import { draftMode, headers } from 'next/headers'
import { getPayload } from 'payload'
import { cache } from 'react'

import { checkRole } from '@/access/utilities'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * A loja só mostra rascunho a quem é administrador **agora**: o cookie do modo
 * rascunho do Next (`__prerender_bypass`) é o mesmo para todo mundo num build,
 * então sozinho não prova nada (cookie vazado, admin que saiu ou perdeu o
 * papel). Cookie ligado **e** `payload.auth` com os cabeçalhos do pedido
 * devolvendo um admin. Erro ao conferir o login: `false` (vai para o log).
 * Só no servidor (lê o pedido). Uma conferência por pedido (`cache` do React):
 * metadados e página dividem a resposta, que nunca passa para outro pedido.
 */
export const isAdminPreview = cache(async (): Promise<boolean> => {
  const { isEnabled } = await draftMode()
  if (!isEnabled) return false

  const payload = await getPayload({ config: configPromise })
  try {
    const { user } = await payload.auth({ headers: await headers() })
    return checkRole(['admin'], user)
  } catch (error) {
    payload.logger.error({
      msg: 'Erro ao conferir o login na pré-visualização',
      ...safeErrorFields(error),
    })
    return false
  }
})
