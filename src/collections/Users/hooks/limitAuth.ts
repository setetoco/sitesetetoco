import type { CollectionAfterLoginHook, CollectionBeforeOperationHook } from 'payload'

import { limitPayloadRequest, type SpentLimit } from '@/lib/rateLimit'
import { countLoginAttempt, forgetLoginAttempt } from '@/lib/rateLimit/wrongPasswords'

/** No `req.context`: como devolver o que esta tentativa gastou do limite por IP. */
const REFUND = 'devolveLoginDoIp'

/**
 * Limite por IP no login (src/lib/rateLimit/), e também por IP +
 * e-mail (o mesmo `toLowerCase().trim()` do Payload): quem erra a senha de uma conta para nela,
 * sem travar a conta para a dona, que entra de outro IP. O cadastro da cliente é a rota da loja
 * (`/conta/cadastro`, com o limite dela); `POST /api/users` é só do admin. O "esqueci a senha"
 * tem o limite no próprio endpoint (src/lib/auth/passwordReset.ts), antes da resposta.
 * Dentro dos limites, a tentativa conta também só pelo e-mail, de todos os IPs: muitas senhas
 * erradas avisam o dono, sem travar (`countLoginAttempt`; a que entra devolve, `forgetLogin`).
 *
 * O do IP só conta senha errada, porque muitas clientes dividem o IP da operadora (D-0097): a certa
 * devolve o que gastou (`forgetLogin`), e a recusada por um dos 2 limites, que nem testou a senha,
 * também. O da conta (IP + e-mail) não devolve: é o teto de quem entra sem parar na própria conta.
 */
export const limitAuth: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'login') {
    const refund = await limitPayloadRequest(req, 'login', undefined, { refundRefused: true })
    const email = (args as { data?: { email?: unknown } }).data?.email
    if (typeof email === 'string') {
      try {
        await limitPayloadRequest(req, 'loginEmail', email.toLowerCase().trim())
      } catch (error) {
        await refund()
        throw error
      }
      // Só os pedidos de fora (o servidor, pela Local API, não conta), como os limites acima.
      if (req.payloadAPI !== 'local' && req.headers) {
        req.context[REFUND] = refund
        await countLoginAttempt(req.payload, email)
      }
    }
  }
  return args
}

/**
 * A tentativa entrou (senha certa): não conta como senha errada. Só a que `limitAuth` contou: a nova
 * senha do "esqueci a senha" também passa por aqui, sem ter gasto nada.
 */
export const forgetLogin: CollectionAfterLoginHook = async ({ req, user }) => {
  const refund = req.context[REFUND] as SpentLimit['refund'] | undefined
  if (!refund) return
  delete req.context[REFUND]
  await refund()
  if (typeof user?.email === 'string') await forgetLoginAttempt(req.payload, user.email)
}
