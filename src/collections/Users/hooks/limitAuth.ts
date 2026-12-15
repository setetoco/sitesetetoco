import type { CollectionBeforeOperationHook } from 'payload'

import { limitPayloadRequest } from '@/lib/rateLimit'

/**
 * Limite por IP no login e no "esqueci a senha" (src/lib/rateLimit/). No login, também por IP +
 * e-mail (o mesmo `toLowerCase().trim()` do Payload): quem erra a senha de uma conta para nela,
 * sem travar a conta para a dona, que entra de outro IP. O cadastro da cliente é a rota da loja
 * (`/conta/cadastro`, com o limite dela); `POST /api/users` é só do admin.
 */
export const limitAuth: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'login') {
    await limitPayloadRequest(req, 'login')
    const email = (args as { data?: { email?: unknown } }).data?.email
    if (typeof email === 'string') {
      await limitPayloadRequest(req, 'loginEmail', email.toLowerCase().trim())
    }
  } else if (operation === 'forgotPassword') {
    await limitPayloadRequest(req, 'forgotPassword')
  }
  return args
}
