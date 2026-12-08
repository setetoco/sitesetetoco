import { APIError, type Payload, type PayloadRequest } from 'payload'
import { RateLimiterMemory, RateLimiterPostgres, RateLimiterRes } from 'rate-limiter-flexible'

import type { Env } from '@/lib/envKey'
import { safeErrorFields } from '@/lib/safeErrorFields'

import { clientIp } from './clientIp'
import { RATE_LIMIT_TABLE } from './table'

/** A frase de quem passou do limite (aprovada pelo dono em 08/12/2026). */
export const TOO_MANY_REQUESTS =
  'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'

const MINUTE = 60

/**
 * Pedidos por IP em cada janela (segundos). Os números são ponto de partida: mudam aqui, num
 * lugar só. Leitura que a tela repete sozinha (estado da compra a cada 5 s, "Conferir" a
 * cada 2 s) tem folga para várias abas e para muitos clientes atrás do mesmo IP da operadora.
 */
export const LIMITS = {
  login: { points: 10, duration: 15 * MINUTE },
  loginEmail: { points: 5, duration: 15 * MINUTE },
  signup: { points: 5, duration: 60 * MINUTE },
  forgotPassword: { points: 5, duration: 60 * MINUTE },
  contact: { points: 5, duration: 10 * MINUTE },
  shipping: { points: 30, duration: MINUTE },
  search: { points: 60, duration: MINUTE },
  stock: { points: 60, duration: MINUTE },
  payment: { points: 10, duration: 10 * MINUTE },
  pixOpen: { points: 20, duration: 10 * MINUTE },
  checkoutStatus: { points: 120, duration: MINUTE },
  checkoutAttempt: { points: 120, duration: MINUTE },
  cart: { points: 120, duration: MINUTE },
  api: { points: 300, duration: MINUTE },
} as const satisfies Record<string, { points: number; duration: number }>

export type LimitName = keyof typeof LIMITS

type Limiter = RateLimiterPostgres

const limiters = new Map<LimitName, Limiter>()

/**
 * O contador de cada limite, na tabela `rate_limits` do Postgres da loja (vale para todos os
 * servidores). Banco fora do ar: o contador em memória do servidor assume (`insuranceLimiter`),
 * e o pedido não fica sem limite nem é recusado por isso.
 */
function limiterFor(payload: Payload, name: LimitName): Limiter {
  let limiter = limiters.get(name)
  if (!limiter) {
    const { points, duration } = LIMITS[name]
    limiter = new RateLimiterPostgres({
      storeClient: (payload.db as unknown as { pool: unknown }).pool,
      storeType: 'pool',
      tableName: RATE_LIMIT_TABLE,
      tableCreated: true,
      // Uma limpeza basta para a tabela inteira: só o primeiro contador a agenda.
      clearExpiredByTimeout: limiters.size === 0,
      keyPrefix: name,
      points,
      duration,
      insuranceLimiter: new RateLimiterMemory({ keyPrefix: name, points, duration }),
    })
    limiters.set(name, limiter)
  }
  return limiter
}

/** Para os testes: esquece os contadores criados (o banco de teste muda entre arquivos). */
export function resetRateLimiters(): void {
  limiters.clear()
}

/**
 * `RATE_LIMITS_OFF=1` desliga os limites nos testes (Vitest e o servidor do e2e fazem muitos
 * pedidos do mesmo IP). Em produção a variável não vale: o limite nunca sai sem querer.
 */
export function rateLimitsOff(env: Env = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.RATE_LIMITS_OFF === '1'
}

export type LimitResult = { ok: true } | { ok: false; retryAfter: number }

/**
 * Gasta 1 pedido do limite `name` para esta chave (o IP, mais o que vier em `extra`). Passou
 * do limite: `{ ok: false, retryAfter }` em segundos, para o `Retry-After`.
 */
export async function consumeLimit(
  payload: Payload,
  name: LimitName,
  headers: Headers,
  extra?: string,
): Promise<LimitResult> {
  if (rateLimitsOff()) return { ok: true }
  const ip = clientIp(headers) ?? 'sem-ip'
  const key = extra ? `${ip}|${extra}` : ip
  try {
    await limiterFor(payload, name).consume(key)
    return { ok: true }
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil(rejection.msBeforeNext / 1000)) }
    }
    // Erro do banco e da memória juntos: deixa passar e registra (nunca a chave, que tem o IP).
    console.error('Limite de pedidos: falha ao contar', {
      limit: name,
      ...safeErrorFields(rejection),
    })
    return { ok: true }
  }
}

/** Resposta 429 das rotas da loja, no formato `{ error }` delas, com `Retry-After`. */
export function tooManyResponse(retryAfter: number): Response {
  return Response.json(
    { error: TOO_MANY_REQUESTS },
    {
      status: 429,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) },
    },
  )
}

/**
 * O limite dentro do Payload (hooks e endpoints): passou dele, erro 429 público com a frase e o
 * `Retry-After`. A Local API (servidor, seed, testes) não conta: não vem de fora.
 */
export async function limitPayloadRequest(
  req: PayloadRequest,
  name: LimitName,
  extra?: string,
): Promise<void> {
  if (req.payloadAPI === 'local' || !req.headers) return
  const result = await consumeLimit(req.payload, name, req.headers, extra)
  if (result.ok) return
  req.responseHeaders ??= new Headers()
  req.responseHeaders.set('Retry-After', String(result.retryAfter))
  throw new APIError(TOO_MANY_REQUESTS, 429, null, true)
}
