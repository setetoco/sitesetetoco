import { isIP } from 'node:net'

/** Chaves de teste públicas da Cloudflare: sempre passam (só aceitam o token falso dela). */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA'

/** Toda chave de teste da Cloudflare, pública ou secreta (`1x…AA`, `2x…AB`, `3x…FF`); a real começa com `0x`. */
const TEST_KEY = /^[123]x0+[A-Z]{2}$/

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const TIMEOUT_MS = 5_000
const ERROR_CODE = /^[a-z-]{1,40}$/

export type TurnstileEnv = { siteKey: string; secretKey: string }

/**
 * Lê e valida as chaves do Turnstile na subida do app (como `melhorEnvioEnv`).
 * Em produção as duas são obrigatórias: faltando, para com o nome (nunca o
 * valor). Fora dela, a variável ausente cai na chave de teste da Cloudflare.
 */
export function turnstileEnv(env: Record<string, string | undefined> = process.env): TurnstileEnv {
  const read = (name: string, testKey: string): string => {
    const value = env[name]
    if (env.NODE_ENV !== 'production' && !value) return testKey
    if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
      throw new Error(`${name} precisa estar definida no .env (sem espaços).`)
    }
    return value
  }
  return {
    siteKey: read('NEXT_PUBLIC_TURNSTILE_SITE_KEY', TURNSTILE_TEST_SITE_KEY),
    secretKey: read('TURNSTILE_SECRET_KEY', TURNSTILE_TEST_SECRET_KEY),
  }
}

/**
 * Na subida do app: valida as chaves (`turnstileEnv`) e avisa se a produção está
 * com chave de teste da Cloudflare. Não para a subida, porque o build local e o
 * `test:perf` rodam em produção com elas; o aviso nunca traz o valor.
 */
export function checkTurnstileAtStartup(
  env: Record<string, string | undefined> = process.env,
): void {
  const keys = Object.values(turnstileEnv(env))
  if (env.NODE_ENV === 'production' && keys.some((key) => TEST_KEY.test(key))) {
    console.warn(
      'Turnstile: chaves de TESTE em produção — o anti-robô aceita qualquer pedido. Troque pelas chaves reais antes de vender.',
    )
  }
}

/**
 * IP de quem fez o pedido, para o `siteverify` (opcional lá): `cf-connecting-ip`
 * ou o 1º item de `x-forwarded-for`. Ausente ou fora do formato → null.
 */
export function requestIp(headers: Headers): string | null {
  const ip = (
    headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]
  )?.trim()
  return ip && isIP(ip) ? ip : null
}

/**
 * Motivos da recusa para o log: só o que tem o formato dos códigos da Cloudflare
 * (`invalid-input-secret`, `timeout-or-duplicate`). O resto da resposta fica fora.
 */
const errorCodes = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((code): code is string => typeof code === 'string' && ERROR_CODE.test(code))
    : []

/**
 * Confere o token do Turnstile na Cloudflare. Só `success: true` passa: recusa,
 * resposta estranha, rede fora ou 5 s sem resposta dão `false` (segurança antes
 * de disponibilidade). A recusa vai para o log com os códigos da Cloudflare
 * (segredo errado ou vencido não pode recusar todo cliente sem rastro); token e
 * segredo nunca vão para log.
 */
export async function verifyTurnstile(
  token: string,
  ip: string | null,
  deps: { fetch: typeof fetch; secretKey: string },
): Promise<boolean> {
  const body = new URLSearchParams({ secret: deps.secretKey, response: token })
  if (ip) body.set('remoteip', ip)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await deps.fetch(SITEVERIFY_URL, {
      method: 'POST',
      body,
      signal: controller.signal,
    })
    if (!res.ok) {
      console.error(`Turnstile: siteverify respondeu HTTP ${res.status}`)
      return false
    }
    const result = (await res.json()) as { success?: unknown; 'error-codes'?: unknown }
    if (result.success === true) return true
    const codes = errorCodes(result['error-codes']).join(', ') || 'sem código'
    console.error(`Turnstile: recusado (${codes})`)
    return false
  } catch (error) {
    console.error(`Turnstile: siteverify falhou (${(error as Error)?.name})`)
    return false
  } finally {
    clearTimeout(timer)
  }
}
