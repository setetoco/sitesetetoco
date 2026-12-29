import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { afterResponse, normalizeEmail } from '@/lib/auth/account'
import { ACCOUNT_MESSAGES, accountBody, accountFail, accountOk } from '@/lib/auth/accountRoute'
import { requestEmailChange } from '@/lib/auth/emailChange'
import { passwordMatches } from '@/lib/auth/password'
import { limitedResponse, spendLimit } from '@/lib/rateLimit'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { CURRENT_PASSWORD_WRONG } from '@/collections/Users/hooks/requireCurrentPassword'
import { signedInUser } from '@/lib/auth/signedInUser'
import { emailSchema } from '@/lib/emailRule'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/email` com `{ email, password }`, logada: pede a troca do e-mail da conta. A senha
 * atual errada gasta também o limite do login da conta (`loginEmail`; a certa devolve o que
 * gastou, D-0052) e dá 400 com a frase dela. Certa: 200 `{ ok: true }`, e o código vai ao endereço
 * novo depois da resposta; endereço que já tem conta não recebe nada, com a mesma resposta
 * (`requestEmailChange`). O e-mail só muda com o código (`/conta/email/codigo`).
 */
const schema = z.object({ email: emailSchema, password: z.string().min(1).max(1024) })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('emailChange', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  try {
    const payload = await getPayload({ config: configPromise })
    // Lança com o banco fora (503 abaixo): o `auth` do Payload, sozinho, diria "sem login".
    const user = await signedInUser(payload, request.headers)
    if (!user) return accountFail(401, ACCOUNT_MESSAGES.login)
    // A senha atual conferida aqui gasta o limite do login da conta, como na troca de senha
    // (`requireCurrentPassword`): quem tem a sessão e não a senha não adivinha por esta rota. A
    // certa devolve o que gastou (D-0052).
    const accountKey = normalizeEmail(user.email)
    const { result, refund } = await spendLimit(payload, 'loginEmail', request.headers, accountKey)
    if (!result.ok) return limitedResponse(result)
    const self = await payload.db.findOne<{ id: number; hash?: string; salt?: string }>({
      collection: 'users',
      where: { id: { equals: user.id } },
    })
    if (!self || !(await passwordMatches(self, body.password)))
      return accountFail(400, CURRENT_PASSWORD_WRONG, { field: 'password' })
    await refund()
    await afterResponse(() => requestEmailChange(payload, user.id, body.email))
    return accountOk()
  } catch (error) {
    console.error('Conta: troca do e-mail indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
