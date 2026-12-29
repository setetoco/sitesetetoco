import { z } from 'zod'

import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'

import { ACCOUNT_NAME_MAX } from './accountName'

/** Textos para a cliente das rotas da conta. */
export const ACCOUNT_MESSAGES = {
  invalid: 'Confira os dados e tente de novo.',
  wrongCode: 'Código incorreto ou expirado. Confira o código ou peça um novo.',
  // O código do cadastro vale com a senha: a recusa lembra as duas saídas (`/conta/codigo`).
  wrongSignUpCode:
    'Código incorreto ou expirado. Confira o código e a senha, ou peça um novo. Se não der certo, use "Esqueci minha senha": ao criar a senha nova pelo link, a sua conta fica confirmada.',
  unavailable: 'Não foi possível concluir agora. Tente de novo em instantes.',
  login: 'Entre na sua conta para continuar.',
} as const

const noStore = { 'Cache-Control': 'no-store' }

export const accountOk = () => Response.json({ ok: true }, { headers: noStore })
export const accountFail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status, headers: noStore })

/** O e-mail como o formulário manda: até 254 caracteres (RFC 5321), sem espaço nas pontas. */
export const emailSchema = z.string().trim().max(254).pipe(z.email())

/**
 * O que o cadastro e o "Reenviar código" recebem: o nome, o e-mail e a senha que estão na tela.
 * A senha passa depois pela regra (`passwordProblem`); o token, por `isHuman`.
 */
export const signUpSchema = z.object({
  name: z.string().trim().min(1).max(ACCOUNT_NAME_MAX),
  email: emailSchema,
  // A regra corta em 64; aqui só o teto do que se lê.
  password: z.string().min(1).max(1024),
  // Conferido em `isHuman` (formato e Cloudflare): fora do formato é robô, não "confira os dados".
  turnstileToken: z.unknown().optional(),
})

/** O corpo JSON da rota validado, ou `null` (corpo grande, ilegível ou fora do formato). */
export async function accountBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.infer<T> | null> {
  try {
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return null
    const parsed = schema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
