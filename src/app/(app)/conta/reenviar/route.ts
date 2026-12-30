import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { afterResponse, resendCode } from '@/lib/auth/account'
import {
  ACCOUNT_MESSAGES,
  accountBody,
  accountFail,
  accountOk,
  signUpSchema,
} from '@/lib/auth/accountRoute'
import { passwordProblem } from '@/lib/auth/passwordPolicy'
import { isHuman } from '@/lib/humanCheck'
import { limitRoute, refuseOutside } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { ROBOT } from '@/lib/turnstileMessages'
import { TURNSTILE_ACTIONS } from '@/lib/turnstilePublic'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/reenviar` com `{ name, email, password }`, o que está na tela do código: um código
 * novo para a conta que ainda não confirmou o e-mail, com o nome e a senha da tela gravados junto
 * (`resendCode`), depois da resposta. O código só confirma com a senha da conta: mandar só o
 * código deixaria sem saída a tela que guarda outra senha (cadastro refeito, página recarregada).
 * Senha fora da regra (D-0034): 400 com a frase da regra, igual para todo e-mail. Senão, sempre
 * 200 `{ ok: true }`, tenha o e-mail conta ou não, no mesmo tempo. Antes de qualquer e-mail, o
 * anti-robô (decisão 7 da parte 6, `isHuman`): sem o token aceito, 403 com o texto dele.
 */
export async function POST(request: Request): Promise<Response> {
  // Antes de tudo, o limite geral (`api`, o mesmo da `/api`): nenhum pedido chama a Cloudflare
  // sem contar (P-2078). O da cliente conta depois do anti-robô.
  const wide = await limitRoute('api', request)
  if (wide) return wide
  const body = await accountBody(request, signUpSchema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  const problem = passwordProblem(body.password, { admin: false, email: body.email })
  if (problem) return accountFail(400, problem, { field: 'password' })
  // O limite da cliente conta depois do anti-robô (P-2078): o pedido que não passa gasta só o
  // contador de fora.
  if (!(await isHuman(body.turnstileToken, request.headers, TURNSTILE_ACTIONS.resend))) {
    return refuseOutside('accountResend', request, accountFail(403, ROBOT))
  }
  const limited = await limitRoute('accountResend', request)
  if (limited) return limited
  try {
    const payload = await getPayload({ config: configPromise })
    await afterResponse(() => resendCode(payload, body))
    return accountOk()
  } catch (error) {
    console.error('Conta: reenvio do código indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
