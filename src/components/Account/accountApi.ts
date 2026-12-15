import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'

/** Textos para a cliente das telas da conta que vêm da rede (lote da parte 3, para o dono). */
export const ACCOUNT_API_COPY = {
  unavailable: 'Não foi possível concluir agora. Tente de novo em instantes.',
  offline: 'Sem conexão. Confira a internet e tente de novo.',
} as const

/**
 * O que a tela faz com a resposta: `ok`, ou a mensagem para mostrar. `field`: o campo de que ela
 * fala (a senha fora da regra), para a tela a mostrar nele.
 */
export type AccountOutcome<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; status: number; message: string; field?: 'password' }

type Body = {
  error?: unknown
  field?: unknown
  errors?: { message?: unknown; data?: { errors?: { path?: unknown; message?: unknown }[] } }[]
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/**
 * A mensagem da recusa: a das rotas da loja (`error`), a da regra da senha do Payload (o
 * `ValidationError` do campo `password`), ou a do limite (429). O resto (erro do Payload em
 * inglês, corpo ilegível) vira a mensagem de quem chama.
 */
function refusalOf(
  status: number,
  body: Body | null,
  fallback: string,
): { message: string; field?: 'password' } {
  if (status === 429) return { message: text(body?.error) ?? TOO_MANY_REQUESTS }
  const own = text(body?.error)
  if (own) return { message: own, ...(body?.field === 'password' ? { field: 'password' } : {}) }
  const invalid = body?.errors?.[0]?.data?.errors?.find((item) => item.path === 'password')
  const policy = text(invalid?.message)
  if (status === 400 && policy) return { message: policy, field: 'password' }
  return { message: fallback }
}

/** POST JSON para a loja, com o cookie da sessão. Nunca lança: a rede vira a mensagem. */
export async function postAccount<T = undefined>(
  url: string,
  body: unknown,
  options: {
    /** A mensagem das recusas que a rota não explica (ex.: o código errado). */
    refused?: string
    /** Lê o corpo do 200 (ex.: a conta que entrou). */
    read?: (body: unknown) => T | undefined
  } = {},
): Promise<AccountOutcome<T>> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, status: 0, message: ACCOUNT_API_COPY.offline }
  }
  const data = (await response.json().catch(() => null)) as Body | null
  if (response.ok) {
    if (!options.read) return { ok: true } as AccountOutcome<T>
    const read = options.read(data)
    if (read !== undefined) return { ok: true, data: read } as AccountOutcome<T>
    return { ok: false, status: response.status, message: ACCOUNT_API_COPY.unavailable }
  }
  const fallback =
    response.status >= 500 || !options.refused ? ACCOUNT_API_COPY.unavailable : options.refused
  return { ok: false, status: response.status, ...refusalOf(response.status, data, fallback) }
}
