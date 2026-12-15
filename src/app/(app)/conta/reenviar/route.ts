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
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * `POST /conta/reenviar` com `{ email }`: um código novo para a conta que ainda não confirmou o
 * e-mail, depois da resposta. Sempre 200 `{ ok: true }`, tenha o e-mail conta ou não, no mesmo tempo.
 */
const schema = z.object({ email: emailSchema })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('accountResend', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  try {
    const payload = await getPayload({ config: configPromise })
    await afterResponse(() => resendCode(payload, body.email))
    return accountOk()
  } catch (error) {
    console.error('Conta: reenvio do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
