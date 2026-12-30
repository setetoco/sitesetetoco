import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { afterResponse, signUp } from '@/lib/auth/account'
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
 * `POST /conta/cadastro` com `{ name, email, password }` (P-1144, P-1208, D-0047). Senha fora da
 * regra (D-0034): 400 com a frase da regra, igual para todo e-mail. Senão, sempre 200
 * `{ ok: true }`, antes do trabalho (`signUp` roda depois da resposta): a tela pede o código que
 * foi ao e-mail, e quem já tem conta recebe o aviso "você já tem conta". Nem a resposta nem o
 * tempo dela dizem se o e-mail tem conta. Antes de qualquer e-mail, o anti-robô (decisão 7 da
 * parte 6, `isHuman`): sem o token aceito, 403 com o texto dele.
 */
export async function POST(request: Request): Promise<Response> {
  // Antes de tudo, o limite geral (`api`, o mesmo da `/api`): nenhum pedido chama a Cloudflare
  // sem contar (P-2078). O da cliente conta depois do anti-robô.
  const wide = await limitRoute('api', request)
  if (wide) return wide
  const body = await accountBody(request, signUpSchema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  // A senha fora da regra volta antes do limite: errar a senha não gasta os cadastros do IP.
  const problem = passwordProblem(body.password, { admin: false, email: body.email })
  if (problem) return accountFail(400, problem, { field: 'password' })
  // Os limites da cliente contam depois do anti-robô (P-2078): o pedido que não passa gasta só o
  // contador de fora, e um robô no mesmo IP não tira a vez de quem se cadastra.
  if (!(await isHuman(body.turnstileToken, request.headers, TURNSTILE_ACTIONS.signup))) {
    return refuseOutside('signup', request, accountFail(403, ROBOT))
  }
  const limited = (await limitRoute('signup', request)) ?? (await limitRoute('signupDay', request))
  if (limited) return limited
  try {
    const payload = await getPayload({ config: configPromise })
    await afterResponse(() => signUp(payload, body))
    return accountOk()
  } catch (error) {
    console.error('Conta: cadastro indisponível', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
