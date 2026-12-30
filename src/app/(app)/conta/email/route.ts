import { z } from 'zod'

import { afterResponse, normalizeEmail } from '@/lib/auth/account'
import { ACCOUNT_MESSAGES, accountBody, accountFail, accountOk } from '@/lib/auth/accountRoute'
import { requestEmailChange } from '@/lib/auth/emailChange'
import { passwordMatches } from '@/lib/auth/password'
import { consumeAccountLimit, consumeKeyLimit, limitedResponse, spendLimit } from '@/lib/rateLimit'
import { signedInGate } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { CURRENT_PASSWORD_WRONG } from '@/collections/Users/hooks/requireCurrentPassword'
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
  try {
    // O limite por IP conta depois do login (P-2078): o pedido sem conta gasta só o contador de
    // fora. Lança com o banco fora (503 abaixo): o `auth` do Payload, sozinho, diria "sem login".
    const gate = await signedInGate(request, { ip: 'emailChange' }, () =>
      accountFail(401, ACCOUNT_MESSAGES.login),
    )
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    const body = await accountBody(request, schema)
    if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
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
    // Cada pedido certo pode mandar um código: no máximo 5 por hora por conta e 5 por dia para o
    // mesmo endereço, de todas as contas (D-0098). Contados com a resposta igual, tenha o
    // endereço conta ou não.
    const byAccount = await consumeAccountLimit(payload, 'emailChangeAccount', user.id)
    if (!byAccount.ok) return limitedResponse(byAccount)
    const target = await consumeKeyLimit(
      payload,
      'emailChangeTarget',
      `email:${normalizeEmail(body.email)}`,
    )
    if (!target.ok) return limitedResponse(target)
    await afterResponse(() => requestEmailChange(payload, user.id, body.email))
    return accountOk()
  } catch (error) {
    console.error('Conta: troca do e-mail indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
