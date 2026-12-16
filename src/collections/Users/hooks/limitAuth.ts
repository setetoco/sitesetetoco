import type { CollectionAfterLoginHook, CollectionBeforeOperationHook } from 'payload'

import { limitPayloadRequest } from '@/lib/rateLimit'
import { countLoginAttempt, forgetLoginAttempt } from '@/lib/rateLimit/wrongPasswords'

/**
 * Limite por IP no login (src/lib/rateLimit/), e também por IP +
 * e-mail (o mesmo `toLowerCase().trim()` do Payload): quem erra a senha de uma conta para nela,
 * sem travar a conta para a dona, que entra de outro IP. O cadastro da cliente é a rota da loja
 * (`/conta/cadastro`, com o limite dela); `POST /api/users` é só do admin. O "esqueci a senha"
 * tem o limite no próprio endpoint (src/lib/auth/passwordReset.ts), antes da resposta.
 * Dentro dos limites, a tentativa conta também só pelo e-mail, de todos os IPs: muitas senhas
 * erradas avisam o dono, sem travar (`countLoginAttempt`; a que entra devolve, `forgetLogin`).
 */
export const limitAuth: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'login') {
    await limitPayloadRequest(req, 'login')
    const email = (args as { data?: { email?: unknown } }).data?.email
    if (typeof email === 'string') {
      await limitPayloadRequest(req, 'loginEmail', email.toLowerCase().trim())
      // Só os pedidos de fora (o servidor, pela Local API, não conta), como os limites acima.
      if (req.payloadAPI !== 'local' && req.headers) await countLoginAttempt(req.payload, email)
    }
  }
  return args
}

/** A tentativa entrou (senha certa): não conta como senha errada. */
export const forgetLogin: CollectionAfterLoginHook = async ({ req, user }) => {
  if (typeof user?.email === 'string') await forgetLoginAttempt(req.payload, user.email)
}
