import { APIError, type CollectionBeforeChangeHook } from 'payload'

import { checkRole } from '@/access/utilities'
import { normalizeEmail } from '@/lib/auth/account'

/** Texto para a cliente. */
export const EMAIL_CHANGE_BLOCKED = 'Para trocar o e-mail da conta, fale com a loja.'

/**
 * A cliente não troca o e-mail da própria conta (D-0047): sem um código no endereço novo, ela
 * poria na conta um e-mail que não é dela. Só o admin troca. A troca com código é o passo 3.2.
 */
export const keepEmail: CollectionBeforeChangeHook = ({ data, operation, originalDoc, req }) => {
  if (operation !== 'update' || !req.user || checkRole(['admin'], req.user)) return data
  const email = (data as { email?: unknown }).email
  const before = (originalDoc as { email?: string } | undefined)?.email ?? ''
  if (typeof email === 'string' && normalizeEmail(email) !== normalizeEmail(before)) {
    throw new APIError(EMAIL_CHANGE_BLOCKED, 403, undefined, true)
  }
  return data
}
