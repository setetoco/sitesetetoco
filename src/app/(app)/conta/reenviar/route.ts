import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { afterResponse, resendCode } from '@/lib/auth/account'
import {
  ACCOUNT_MESSAGES,
  accountBody,
  accountFail,
  accountOk,
  emailSchema,
} from '@/lib/auth/accountRoute'
import { isHuman } from '@/lib/humanCheck'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { ROBOT } from '@/lib/turnstileMessages'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/reenviar` com `{ email }`: um código novo para a conta que ainda não confirmou o
 * e-mail, depois da resposta. Sempre 200 `{ ok: true }`, tenha o e-mail conta ou não, no mesmo tempo.
 * Antes, o anti-robô (decisão 7 da parte 6, `isHuman`): sem o token aceito, 403 com o texto dele.
 */
const schema = z.object({ email: emailSchema, turnstileToken: z.unknown().optional() })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('accountResend', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  if (!(await isHuman(body.turnstileToken, request.headers))) return accountFail(403, ROBOT)
  try {
    const payload = await getPayload({ config: configPromise })
    await afterResponse(() => resendCode(payload, body.email))
    return accountOk()
  } catch (error) {
    console.error('Conta: reenvio do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
