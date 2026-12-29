import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'

/** Textos para a cliente das telas da conta que vêm da rede (aprovados pelo dono: D-0052). */
export const ACCOUNT_API_COPY = {
  unavailable: 'Não foi possível concluir agora. Tente de novo em instantes.',
  offline: 'Sem conexão. Confira a internet e tente de novo.',
} as const

/** O campo de que a recusa fala: a senha (fora da regra, ou a atual nas rotas da loja) ou a atual. */
type AccountField = 'password' | 'currentPassword'

/**
 * O que a tela faz com a resposta: `ok`, ou a mensagem para mostrar. `field`: o campo de que ela
 * fala, para a tela a mostrar nele.
 */
export type AccountOutcome<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; status: number; message: string; field?: AccountField }

type Body = {
  error?: unknown
  field?: unknown
  errors?: { message?: unknown; data?: { errors?: { path?: unknown; message?: unknown }[] } }[]
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

const FIELDS: readonly unknown[] = ['password', 'currentPassword'] satisfies AccountField[]
const isField = (value: unknown): value is AccountField => FIELDS.includes(value)

/**
 * A mensagem da recusa: a das rotas da loja (`error`), a dos campos de senha no Payload (o
 * `ValidationError` da regra da senha ou da senha atual, já em português), a do limite (429) ou a
 * do pedido sem IP (503).
 * O resto (erro do Payload em inglês, corpo ilegível) vira a mensagem de quem chama.
 */
function refusalOf(
  status: number,
  body: Body | null,
  fallback: string,
): { message: string; field?: AccountField } {
  if (status === 429) return { message: text(body?.error) ?? TOO_MANY_REQUESTS }
  // O pedido sem o IP na loja no ar (P-1136): as rotas do Payload (login, esqueci a senha, salvar
  // a conta) o recusam no formato delas; a tela mostra a mesma frase das rotas da loja (D-0058).
  if (status === 503 && text(body?.errors?.[0]?.message) === NO_CLIENT_IP) {
    return { message: NO_CLIENT_IP }
  }
  const own = text(body?.error)
  if (own) return { message: own, ...(isField(body?.field) ? { field: body.field } : {}) }
  const invalid = body?.errors?.[0]?.data?.errors?.find((item) => isField(item.path))
  const message = text(invalid?.message)
  if (status === 400 && message && isField(invalid?.path)) return { message, field: invalid.path }
  return { message: fallback }
}

/** JSON para a loja (POST, ou PATCH na conta), com o cookie da sessão. Nunca lança: a rede vira a mensagem. */
export async function postAccount<T = undefined>(
  url: string,
  body: unknown,
  options: {
    /** A mensagem das recusas que a rota não explica (ex.: o código errado). */
    refused?: string
    /** Só a recusa com este status é a `refused`; as outras que a rota não explica, `unavailable`. */
    refusedOn?: number
    /** Lê o corpo do 200 (ex.: a conta que entrou). */
    read?: (body: unknown) => T | undefined
    method?: 'POST' | 'PATCH'
  } = {},
): Promise<AccountOutcome<T>> {
  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'POST',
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
  const explained =
    response.status < 500 &&
    (options.refusedOn === undefined || options.refusedOn === response.status)
  const fallback = (explained && options.refused) || ACCOUNT_API_COPY.unavailable
  return { ok: false, status: response.status, ...refusalOf(response.status, data, fallback) }
}
