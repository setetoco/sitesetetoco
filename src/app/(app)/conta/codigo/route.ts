import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { confirmCode } from '@/lib/auth/account'
import {
  ACCOUNT_MESSAGES,
  accountBody,
  accountFail,
  accountOk,
  emailSchema,
} from '@/lib/auth/accountRoute'
import { CODE_PATTERN } from '@/lib/auth/emailCode'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/codigo` com `{ email, code, password }`: confirma o e-mail da conta (D-0047). O
 * código vale só junto com a senha atual da conta (a que a tela acabou de cadastrar). Certo: 200
 * `{ ok: true }`, e a tela entra com essa senha. Errado, vencido, sem tentativas, outra senha ou
 * e-mail sem conta pendente: o mesmo 400.
 */
const schema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(CODE_PATTERN),
  password: z.string().min(1).max(1024),
})

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('accountCode', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.wrongSignUpCode)
  try {
    const payload = await getPayload({ config: configPromise })
    return (await confirmCode(payload, body.email, body.code, body.password))
      ? accountOk()
      : accountFail(400, ACCOUNT_MESSAGES.wrongSignUpCode)
  } catch (error) {
    console.error('Conta: confirmação do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
