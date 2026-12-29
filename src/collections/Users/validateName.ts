import type { TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { ACCOUNT_NAME_MAX } from '@/lib/auth/accountName'
import { fullNameProblem } from '@/lib/nameRule'

const blank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === ''

/**
 * O nome da conta no servidor. O nome que a cliente troca passa pela regra das telas
 * (`fullNameSchema`: nome e sobrenome), e ela não apaga o que a conta já tem. O nome que não
 * muda não é conferido de novo: a conta sem nome (a criada no painel, a que entrou por "Esqueci
 * minha senha" num cadastro alheio) e a de um nome antigo seguem salvando o resto. No painel, o
 * admin grava e apaga, até `ACCOUNT_NAME_MAX` letras.
 */
export const validateName: TextFieldSingleValidation = (value, options) => {
  const { previousValue, req } = options
  const customer = req.user != null && !req.user.roles?.includes('admin')
  const unchanged = value === previousValue || (blank(value) && blank(previousValue))
  if (customer && !unchanged) {
    const problem = fullNameProblem(typeof value === 'string' ? value : '')
    if (problem !== true) return problem
  }
  return text(value, { ...options, maxLength: ACCOUNT_NAME_MAX })
}
