import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { afterResponse, signUp } from '@/lib/auth/account'
import {
  ACCOUNT_MESSAGES,
  accountBody,
  accountFail,
  accountOk,
  emailSchema,
} from '@/lib/auth/accountRoute'
import { passwordProblem } from '@/lib/auth/passwordPolicy'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * `POST /conta/cadastro` com `{ name, email, password }` (P-1144, P-1208, D-0047). Senha fora da
 * regra (D-0034): 400 com a frase da regra, igual para todo e-mail. Senão, sempre 200
 * `{ ok: true }`, antes do trabalho (`signUp` roda depois da resposta): a tela pede o código que
 * foi ao e-mail, e quem já tem conta recebe o aviso "você já tem conta". Nem a resposta nem o
 * tempo dela dizem se o e-mail tem conta.
 */
const schema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  // A regra corta em 64; aqui só o teto do que se lê.
  password: z.string().min(1).max(1024),
})

export async function POST(request: Request): Promise<Response> {
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  // A senha fora da regra volta antes do limite: errar a senha não gasta os cadastros do IP.
  const problem = passwordProblem(body.password, { admin: false, email: body.email })
  if (problem) return accountFail(400, problem, { field: 'password' })
  const limited = await limitRoute('signup', request)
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
