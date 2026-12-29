import type { TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { ACCOUNT_NAME_MAX, ACCOUNT_NAME_REQUIRED } from '@/lib/auth/accountName'

const blank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === ''

/**
 * O nome da conta no servidor, com a regra das telas: até `ACCOUNT_NAME_MAX` letras, e a cliente
 * não apaga o nome que a conta já tem. A conta sem nome (a do admin, a criada no painel) segue
 * salvando o resto: só a troca de um nome por nada é recusada. O admin apaga, pelo painel.
 */
export const validateName: TextFieldSingleValidation = (value, options) => {
  const { previousValue, req } = options
  const customer = req.user != null && !req.user.roles?.includes('admin')
  if (customer && blank(value) && !blank(previousValue)) return ACCOUNT_NAME_REQUIRED
  return text(value, { ...options, maxLength: ACCOUNT_NAME_MAX })
}
