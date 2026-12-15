import { z } from 'zod'

import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'

/** Textos para a cliente das rotas da conta. */
export const ACCOUNT_MESSAGES = {
  invalid: 'Confira os dados e tente de novo.',
  wrongCode: 'Código incorreto ou expirado. Confira o código ou peça um novo.',
  unavailable: 'Não foi possível concluir agora. Tente de novo em instantes.',
  login: 'Entre na sua conta para continuar.',
} as const

const noStore = { 'Cache-Control': 'no-store' }

export const accountOk = () => Response.json({ ok: true }, { headers: noStore })
export const accountFail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status, headers: noStore })

/** O e-mail como o formulário manda: até 254 caracteres (RFC 5321), sem espaço nas pontas. */
export const emailSchema = z.string().trim().max(254).pipe(z.email())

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
