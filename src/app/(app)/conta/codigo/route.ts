import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { z } from 'zod'

import { confirmCode } from '@/lib/auth/account'
import { ACCOUNT_MESSAGES, accountBody, accountFail, accountOk } from '@/lib/auth/accountRoute'
import { CODE_PATTERN } from '@/lib/auth/emailCode'
import { CODE_REFUSAL_MS, settleAt } from '@/lib/auth/steadyTime'
import { limitedResponse, spendLimit } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { emailSchema } from '@/lib/emailRule'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/codigo` com `{ email, code, password }`: confirma o e-mail da conta (D-0047). O
 * código vale só junto com a senha atual da conta (a que a tela acabou de cadastrar). Certo: 200
 * `{ ok: true }`, e a tela entra com essa senha. Errado, vencido, sem tentativas, outra senha ou
 * e-mail sem conta pendente: o mesmo 400, no mesmo tempo mínimo (`CODE_REFUSAL_MS`).
 */
const schema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(CODE_PATTERN),
  password: z.string().min(1).max(1024),
})

export async function POST(request: Request): Promise<Response> {
  const startedAt = Date.now()
  let payload: Payload
  try {
    payload = await getPayload({ config: configPromise })
  } catch (error) {
    console.error('Conta: confirmação do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
  const { result, refund } = await spendLimit(payload, 'accountCode', request.headers)
  if (!result.ok) return limitedResponse(result)
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.wrongSignUpCode)
  try {
    if (await confirmCode(payload, body.email, body.code, body.password)) {
      // O código certo devolve o que gastou (P-2078): só os errados enchem o limite do IP.
      await refund()
      return accountOk()
    }
    await settleAt(startedAt, CODE_REFUSAL_MS)
    return accountFail(400, ACCOUNT_MESSAGES.wrongSignUpCode)
  } catch (error) {
    console.error('Conta: confirmação do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
