import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { afterResponse } from '@/lib/auth/account'
import { ACCOUNT_MESSAGES, accountBody, accountFail, accountOk } from '@/lib/auth/accountRoute'
import { CODE_PATTERN } from '@/lib/auth/emailCode'
import { confirmEmailChange, noticeEmailChanged } from '@/lib/auth/emailChange'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { signedInUser } from '@/lib/auth/signedInUser'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/email/codigo` com `{ code }`, logada: confirma a troca do e-mail pedida em
 * `/conta/email`. Certo: 200 `{ ok: true }`, o e-mail da conta muda e o antigo recebe o aviso.
 * Errado, vencido, sem tentativas, sem troca pedida ou endereço que ganhou dona: o mesmo 400.
 */
const schema = z.object({ code: z.string().trim().regex(CODE_PATTERN) })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('accountCode', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.wrongCode)
  try {
    const payload = await getPayload({ config: configPromise })
    // Lança com o banco fora (503 abaixo): o `auth` do Payload, sozinho, diria "sem login".
    const user = await signedInUser(payload, request.headers)
    if (!user) return accountFail(401, ACCOUNT_MESSAGES.login)
    // A sessão deste aparelho: a estratégia do JWT do Payload a põe em `_sid` (fora dos tipos).
    const sid = (user as { _sid?: unknown })._sid
    const keep = typeof sid === 'string' ? sid : undefined
    const changed = await confirmEmailChange(payload, user.id, body.code, keep)
    if (!changed) return accountFail(400, ACCOUNT_MESSAGES.wrongCode)
    await afterResponse(() => noticeEmailChanged(payload, changed.previousEmail, user.id))
    return accountOk()
  } catch (error) {
    console.error('Conta: confirmação da troca do e-mail indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
