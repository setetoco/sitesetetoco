import { isIP } from 'node:net'

import { readKey, type Env } from './envKey'
import { safeErrorFields } from '@/lib/safeErrorFields'

/** Chaves de teste públicas da Cloudflare: sempre passam (só aceitam o token falso dela). */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA'

/** Toda chave de teste da Cloudflare, pública ou secreta (`1x…AA`, `2x…AB`, `3x…FF`); a real começa com `0x`. */
const TEST_KEY = /^[123]x0+[A-Z]{2}$/

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
/** Teto do `siteverify`; o prazo da tela para o pagamento conta com ele (`INITIATE_DEADLINE_MS`). */
export const TIMEOUT_MS = 5_000
const ERROR_CODE = /^[a-z-]{1,40}$/

export type TurnstileEnv = { siteKey: string; secretKey: string }

/**
 * Chave pública, a única que vai para o navegador: é esta que as páginas passam
 * ao componente do cliente (nunca o retorno de `turnstileEnv`, que traz o segredo).
 */
export function turnstileSiteKey(env: Env = process.env): string {
  return readKey(env, 'NEXT_PUBLIC_TURNSTILE_SITE_KEY', TURNSTILE_TEST_SITE_KEY)
}

/** As duas chaves, só para o servidor (o `siteverify` usa o segredo). */
export function turnstileEnv(env: Env = process.env): TurnstileEnv {
  return {
    siteKey: turnstileSiteKey(env),
    secretKey: readKey(env, 'TURNSTILE_SECRET_KEY', TURNSTILE_TEST_SECRET_KEY),
  }
}

/**
 * Na subida do app: valida as chaves (`turnstileEnv`) e avisa se a produção está
 * com chave de teste da Cloudflare. Não para a subida, porque o build local e o
 * `test:perf` rodam em produção com elas; o aviso nunca traz o valor.
 */
export function checkTurnstileAtStartup(env: Env = process.env): void {
  const keys = Object.values(turnstileEnv(env))
  if (env.NODE_ENV === 'production' && keys.some((key) => TEST_KEY.test(key))) {
    console.warn(
      'Turnstile: chaves de TESTE em produção — o anti-robô não protege a loja. Troque pelas chaves reais antes de vender.',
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
 * O único código do `siteverify` que em uso normal vem do visitante (documentação da
 * Cloudflare, "Error codes reference"): token vencido ou já usado. Muitos seguidos podem
 * ser a tela reenviando o mesmo token: o alerta da etapa 19 olha também este aviso
 * (P-1906 em `docs/02-planejamento/pendencias.md`). Os outros indicam
 * problema da loja ou da Cloudflare, ou podem indicar: `invalid-input-response` (token
 * inválido) também vem quando a chave pública e o segredo não são do mesmo widget.
 */
const VISITOR_CODE = 'timeout-or-duplicate'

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
 * (segredo errado ou vencido não pode recusar todo cliente sem rastro): aviso
 * quando o único código é o do token vencido ou repetido, erro no resto; token e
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
    const raw: unknown = result['error-codes']
    const codes = errorCodes(raw)
    // Aviso só quando tudo o que veio é o código do visitante; código da loja, desconhecido,
    // fora do formato (descartado do log) ou nenhum é erro: alguém precisa olhar.
    const byVisitor =
      Array.isArray(raw) && raw.length > 0 && raw.every((code) => code === VISITOR_CODE)
    const message = `Turnstile: recusado (${codes.join(', ') || 'sem código'})`
    if (byVisitor) console.warn(message)
    else console.error(message)
    return false
  } catch (error) {
    console.error('Turnstile: siteverify falhou', safeErrorFields(error))
    return false
  } finally {
    clearTimeout(timer)
  }
}
