import { APIError, extractJWT, type CollectionAfterMeHook } from 'payload'

import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import { signedInUser } from '@/lib/auth/signedInUser'

/**
 * O "quem sou eu" (`GET /api/users/me`) que veio com a chave da sessão e sem conta: ou a sessão
 * acabou, ou o banco falhou na leitura, que o `auth` do Payload engole e também responde "sem
 * conta" (a cliente logada veria "Entrar" no checkout). A leitura de novo separa os dois
 * (`signedInUser`): com o banco fora, o erro sobe; se a falha já passou, 503. Nos dois a tela
 * pergunta de novo (`AuthProvider`). Sem a chave, é visitante, e nada é lido.
 */
export const failUnsureMe: CollectionAfterMeHook = async ({ req, response }) => {
  if ((response as { user?: unknown }).user || !extractJWT(req)) return response
  if (await signedInUser(req.payload, req.headers)) {
    throw new APIError(ACCOUNT_MESSAGES.unavailable, 503)
  }
  return response
}
