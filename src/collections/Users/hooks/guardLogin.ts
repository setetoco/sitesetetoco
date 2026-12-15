import { AuthenticationError, type CollectionBeforeOperationHook } from 'payload'

import { normalizeEmail } from '@/lib/auth/account'
import { equalWork } from '@/lib/auth/password'

/**
 * O login antes da senha (P-1144, S2; D-0047). E-mail sem conta ou com o e-mail por confirmar:
 * o mesmo erro da senha errada, com o mesmo trabalho (a busca da conta e o PBKDF2 da senha). Sem
 * isso, o Payload responde o e-mail sem conta antes de conferir a senha (o tempo conta que a conta
 * não existe), e a conta por confirmar, cuja senha quem a criou sabe, responderia diferente.
 * No "esqueci a senha", só marca o pedido para `refuseUnconfirmedEmail` confirmar o e-mail.
 */
export const guardLogin: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'resetPassword') {
    req.context.passwordReset = true
    return args
  }
  if (operation !== 'login') return args
  const data = (args as { data?: { email?: unknown; password?: unknown } }).data
  if (typeof data?.email !== 'string' || typeof data.password !== 'string') return args
  const email = normalizeEmail(data.email)
  // Sem e-mail ou sem senha: o erro de validação do próprio Payload, igual para todo e-mail.
  if (!email || data.password.trim() === '') return args
  const where = { email: { equals: email } }
  const account = await req.payload.db.findOne<{ id: number; emailUnconfirmed?: boolean | null }>({
    collection: 'users',
    where,
    req,
  })
  if (account && !account.emailUnconfirmed) return args
  // A conta de verdade passa por 2 buscas (esta e a do Payload) e pelo PBKDF2: este caminho também.
  await req.payload.db.findOne({ collection: 'users', where, req })
  await equalWork(req.payload, data.password)
  throw new AuthenticationError(req.t)
}
