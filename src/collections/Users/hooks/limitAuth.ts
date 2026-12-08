import type { CollectionBeforeOperationHook } from 'payload'

import { checkRole } from '@/access/utilities'
import { limitPayloadRequest } from '@/lib/rateLimit'

/**
 * Limite por IP no login, no cadastro e no "esqueci a senha" (src/lib/rateLimit/). No login,
 * também por IP + e-mail (o mesmo `toLowerCase().trim()` do Payload): quem erra a senha de uma
 * conta para nela, sem travar a conta para a dona, que entra de outro IP. O admin criando
 * usuário no painel não conta como cadastro.
 */
export const limitAuth: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'login') {
    await limitPayloadRequest(req, 'login')
    const email = (args as { data?: { email?: unknown } }).data?.email
    if (typeof email === 'string') {
      await limitPayloadRequest(req, 'loginEmail', email.toLowerCase().trim())
    }
  } else if (operation === 'create' && !checkRole(['admin'], req.user)) {
    await limitPayloadRequest(req, 'signup')
  } else if (operation === 'forgotPassword') {
    await limitPayloadRequest(req, 'forgotPassword')
  }
  return args
}
