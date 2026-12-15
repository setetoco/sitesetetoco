import { createHash } from 'node:crypto'

import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { APIError, createLocalReq, type Payload, type PayloadRequest } from 'payload'
import { RateLimiterMemory, RateLimiterPostgres, RateLimiterRes } from 'rate-limiter-flexible'

import type { Env } from '@/lib/envKey'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { isStoreLive } from '@/lib/startup/readyToServe'
import { type OwnerAlertKind, queueOwnerAlert } from '@/payments/jobs/ownerAlert'

import { clientIp } from './clientIp'
import { RATE_LIMIT_TABLE } from './table'

import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from './messages'

export { NO_CLIENT_IP, TOO_MANY_REQUESTS }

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
  // A conta: cada reenvio custa um envio (um e-mail por endereço por minuto, em
  // src/lib/auth/account.ts); o código tem 1 milhão de valores, e cada conta aceita 5 tentativas
  // por código (src/lib/auth/emailCode.ts).
  accountResend: { points: 10, duration: 60 * MINUTE },
  accountCode: { points: 20, duration: 15 * MINUTE },
  // Troca do e-mail: cada pedido confere a senha atual e pode mandar um e-mail.
  emailChange: { points: 5, duration: 60 * MINUTE },
  contact: { points: 5, duration: 10 * MINUTE },
  shipping: { points: 30, duration: MINUTE },
  search: { points: 60, duration: MINUTE },
  // A busca da página `/shop?q=` (até 2 consultas ao índice por pedido; P-1702). Cada filtro,
  // ordem e página de uma busca conta: a mesma folga das sugestões.
  catalogSearch: { points: 60, duration: MINUTE },
  stock: { points: 60, duration: MINUTE },
  payment: { points: 10, duration: 10 * MINUTE },
  pixOpen: { points: 20, duration: 10 * MINUTE },
  checkoutStatus: { points: 120, duration: MINUTE },
  checkoutAttempt: { points: 120, duration: MINUTE },
  cart: { points: 120, duration: MINUTE },
  // A junção do carrinho no login (`POST /conta/carrinho`): uma por entrada na conta. Separada
  // do `cart`: as edições de carrinho de outras pessoas no mesmo IP não a barram.
  cartJoin: { points: 30, duration: MINUTE },
  // A desistência da compra (`POST /conta/desistencia`): cada uma grava e manda 2 e-mails; repetir
  // a mesma não manda de novo. Folga para quem tenta de novo depois de uma falha.
  withdrawal: { points: 10, duration: 10 * MINUTE },
  api: { points: 300, duration: MINUTE },
  // As leituras da `/api` (GET, HEAD, OPTIONS e o `POST` que vira `GET`): a loja lê a conta e o
  // carrinho a cada tela, e o painel faz várias leituras por tela (P-1137).
  apiRead: { points: 600, duration: MINUTE },
  // Não é limite de pedidos: conta recusas de cartão por conta e por IP (D-0044, números
  // provisórios; `countCardRefusal`). A 3ª recusa numa hora pausa o cartão (`CARD_PAUSE_SECONDS`).
  cardRefusals: { points: 3, duration: 60 * MINUTE },
  // Não é limite de pedidos: cada alarme ao dono (`alarmOwner`) sai no máximo 1 vez por hora para
  // todos os servidores juntos (uma chave por tipo de aviso; P-1136).
  ownerAlarm: { points: 1, duration: 60 * MINUTE },
} as const satisfies Record<string, { points: number; duration: number }>

export type LimitName = keyof typeof LIMITS

type Limiter = RateLimiterPostgres

/**
 * Limites que barram na memória depois de gastos (`inMemoryBlockOnConsumed`). O `refundLimit`
 * (`reward`) não solta uma chave já barrada: não devolver pedidos destes limites. O `ownerAlarm`
 * também: numa falha da hospedagem, cada pedido sem IP iria ao banco só para saber que o alarme
 * já saiu.
 */
const MEMORY_BLOCK = new Set<LimitName>(['api', 'apiRead', 'cart', 'ownerAlarm'])
type PgPool = PostgresAdapter['pool']

const limiters = new Map<LimitName, Limiter>()
let ownPool: PgPool | undefined

/**
 * Conexões só do limite, com o mesmo endereço do banco da loja. O limite conta dentro de
 * operações do Payload que já seguram uma conexão (a transação do carrinho, do cadastro): no
 * pool da loja, ele esperaria uma conexão presa por quem aguarda a trava do carrinho, e a loja
 * parava. Poucas conexões e prazo curto (meio segundo): sob enxurrada, o contador em memória
 * assume logo, sem segurar o pedido do cliente.
 */
function limiterPool(payload: Payload): PgPool {
  if (!ownPool) {
    const storePool = (payload.db as unknown as PostgresAdapter).pool
    // O construtor do próprio pool da loja: o mesmo `pg`, sem pacote novo no projeto.
    const Pool = storePool.constructor as new (config: PgPool['options']) => PgPool
    ownPool = new Pool({ ...storePool.options, max: 3, connectionTimeoutMillis: 500 })
    // Conexão parada que cai (banco reiniciou) não derruba o servidor.
    ownPool.on('error', (error) =>
      console.error('Limite de pedidos: conexão perdida', safeErrorFields(error)),
    )
  }
  return ownPool
}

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
      storeClient: limiterPool(payload),
      storeType: 'pool',
      tableName: RATE_LIMIT_TABLE,
      tableCreated: true,
      // Uma limpeza basta para a tabela inteira: só o primeiro contador a agenda.
      clearExpiredByTimeout: limiters.size === 0,
      keyPrefix: name,
      points,
      duration,
      insuranceLimiter: new RateLimiterMemory({ keyPrefix: name, points, duration }),
      // Os limites gerais da `/api`: quem passou fica barrado na memória do servidor até a janela
      // virar, sem uma ida ao banco por pedido de uma enxurrada.
      ...(MEMORY_BLOCK.has(name) ? { inMemoryBlockOnConsumed: points } : {}),
    })
    limiters.set(name, limiter)
  }
  return limiter
}

/** Para os testes: esquece os contadores e fecha as conexões deles (o banco muda entre arquivos). */
export function resetRateLimiters(): void {
  limiters.clear()
  warnedNoIp.clear()
  void ownPool?.end().catch(() => undefined)
  ownPool = undefined
}

/**
 * `RATE_LIMITS_OFF=1` desliga os limites nos testes (Vitest e o servidor do e2e fazem muitos
 * pedidos do mesmo IP). Em produção a variável não vale: o limite nunca sai sem querer.
 */
export function rateLimitsOff(env: Env = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.RATE_LIMITS_OFF === '1'
}

/**
 * `noIp`: o pedido chegou sem o IP do cliente na loja no ar e foi recusado sem contar (P-1136).
 * Quem responde usa 503 e `NO_CLIENT_IP`, não o 429 do limite.
 */
export type LimitResult = { ok: true } | { ok: false; retryAfter: number; noIp?: true }

/** Quanto pedir para esperar quando o pedido vem sem IP: a correção é da hospedagem. */
export const NO_IP_RETRY_SECONDS = 60

/** Limites que já avisaram de pedido sem IP: um aviso por limite e por servidor basta. */
const warnedNoIp = new Set<LimitName>()

/**
 * O IP do pedido. Sem ele (fora da loja no ar: dev, testes, perf), uma chave só para todos e um
 * aviso: é configuração da hospedagem.
 */
function ipKey(name: LimitName, ip: string | null): string {
  if (ip) return ip
  if (!warnedNoIp.has(name)) {
    warnedNoIp.add(name)
    console.warn('Limite de pedidos: pedido sem IP (confira o TRUSTED_IP_HEADER)', { limit: name })
  }
  return 'sem-ip'
}

/**
 * Um alarme ao dono: o erro `msg` no log e o aviso `kind` por e-mail, no máximo 1 vez por hora
 * para todos os servidores (a chave `ownerAlarm:<kind>` na tabela dos limites). O aviso vai num
 * pedido próprio, fora da transação de quem chamou. Falha ao contar ou ao avisar: só o log (o
 * alarme nunca derruba quem chamou).
 */
async function alarmOwner(
  payload: Payload,
  kind: OwnerAlertKind,
  msg: string,
): Promise<void> {
  try {
    await limiterFor(payload, 'ownerAlarm').consume(kind)
  } catch (rejection) {
    // Já saiu nesta hora: nada a fazer. Banco e memória falharam juntos: o log diz.
    if (rejection instanceof RateLimiterRes) return
    payload.logger.error({ msg, alarme: kind, ...safeErrorFields(rejection) })
    return
  }
  payload.logger.error({ msg })
  try {
    await queueOwnerAlert(await createLocalReq({}, payload), { kind })
  } catch (error) {
    payload.logger.error({
      msg: 'Alarme ao dono: falha ao avisar',
      alarme: kind,
      ...safeErrorFields(error),
    })
  }
}

const NO_IP_ALARM =
  'Pedidos sem o IP do cliente na loja no ar: recusados (confira o TRUSTED_IP_HEADER e o proxy)'

/** Resumo da chave extra (o e-mail): tamanho fixo na coluna e o e-mail fora do banco. */
const digest = (value: string) => createHash('sha256').update(value).digest('base64url')

/** A chave de um limite: o IP, mais o resumo de `extra` (o e-mail). */
function limitKey(name: LimitName, headers: Headers, extra?: string): string {
  const ip = ipKey(name, clientIp(headers))
  return extra ? `${ip}|${digest(extra)}` : ip
}

/**
 * Gasta 1 pedido do limite `name` para esta chave (o IP, mais o resumo de `extra`). Passou
 * do limite: `{ ok: false, retryAfter }` em segundos, para o `Retry-After`. Na loja no ar, o
 * pedido sem IP é recusado sem contar (`noIp`, decisão 3 da parte 6): numa chave só, a loja inteira dividiria
 * cada limite.
 */
export async function consumeLimit(
  payload: Payload,
  name: LimitName,
  headers: Headers,
  extra?: string,
): Promise<LimitResult> {
  if (rateLimitsOff()) return { ok: true }
  if (!clientIp(headers) && isStoreLive(process.env)) {
    await alarmOwner(payload, 'sem-ip', NO_IP_ALARM)
    return { ok: false, retryAfter: NO_IP_RETRY_SECONDS, noIp: true }
  }
  const key = limitKey(name, headers, extra)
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

/**
 * Devolve o pedido que `consumeLimit` gastou nesta mesma chamada, quando ele se mostrou legítimo:
 * a senha atual certa na troca de senha ou de e-mail não gasta o limite do login da conta
 * (D-0052). Gasta antes e devolve depois, e não confere antes para gastar só no erro: pedidos ao
 * mesmo tempo não passam do limite. Falha ao devolver: só o registro (o pedido fica gasto).
 */
export async function refundLimit(
  payload: Payload,
  name: LimitName,
  headers: Headers,
  extra?: string,
): Promise<void> {
  if (rateLimitsOff()) return
  try {
    await limiterFor(payload, name).reward(limitKey(name, headers, extra))
  } catch (error) {
    console.error('Limite de pedidos: falha ao devolver', {
      limit: name,
      ...safeErrorFields(error),
    })
  }
}

/** Quanto o cartão fica pausado, contado da recusa que atingiu o teto (D-0044). */
export const CARD_PAUSE_SECONDS = 60 * MINUTE

/**
 * As chaves do teto de recusas: a conta e o IP do pedido. Sem IP (hospedagem mal configurada),
 * só a conta: a chave única `sem-ip` pausaria o cartão de todos os clientes.
 */
function cardKeys(headers: Headers, accountId: number): string[] {
  const ip = clientIp(headers)
  return [`conta:${accountId}`, ...(ip ? [`ip:${ip}`] : [])]
}

/**
 * O cartão está pausado para esta conta ou este IP (D-0044)? Pausado: `{ ok: false, retryAfter }`,
 * em segundos. Falha ao ler o contador: deixa pagar e registra (nunca a chave, que tem o IP).
 */
export async function cardPaused(
  payload: Payload,
  headers: Headers,
  accountId: number,
): Promise<LimitResult> {
  if (rateLimitsOff()) return { ok: true }
  try {
    const limiter = limiterFor(payload, 'cardRefusals')
    const found = await Promise.all(cardKeys(headers, accountId).map((key) => limiter.get(key)))
    const waitMs = Math.max(
      0,
      ...found.map((res) =>
        res && res.consumedPoints >= LIMITS.cardRefusals.points ? res.msBeforeNext : 0,
      ),
    )
    return waitMs > 0 ? { ok: false, retryAfter: Math.ceil(waitMs / 1000) } : { ok: true }
  } catch (error) {
    console.error('Teto de recusas do cartão: falha ao ler', safeErrorFields(error))
    return { ok: true }
  }
}

/**
 * Conta uma recusa de cartão na conta e no IP. A que atinge o teto pausa a chave por
 * `CARD_PAUSE_SECONDS` a partir de agora (não do começo da janela) e devolve `true`: a resposta
 * dessa recusa já avisa da pausa. Falha ao contar: só o registro (a recusa não muda).
 */
export async function countCardRefusal(
  payload: Payload,
  headers: Headers,
  accountId: number,
): Promise<boolean> {
  if (rateLimitsOff()) return false
  const counted = await Promise.allSettled(
    cardKeys(headers, accountId).map(async (key) => {
      const limiter = limiterFor(payload, 'cardRefusals')
      const res = await limiter.penalty(key)
      if (res.consumedPoints < LIMITS.cardRefusals.points) return false
      await limiter.block(key, CARD_PAUSE_SECONDS)
      return true
    }),
  )
  let paused = false
  for (const result of counted) {
    if (result.status === 'fulfilled') paused ||= result.value
    else console.error('Teto de recusas do cartão: falha ao contar', safeErrorFields(result.reason))
  }
  return paused
}

/** Resposta 429 das rotas da loja, no formato `{ error }` delas, com `Retry-After`. */
function tooManyResponse(retryAfter: number): Response {
  return Response.json(
    { error: TOO_MANY_REQUESTS },
    {
      status: 429,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) },
    },
  )
}

/** A recusa de um limite, no formato `{ error }` das rotas: 429, ou 503 no pedido sem IP. */
export function limitedResponse(result: Extract<LimitResult, { ok: false }>): Response {
  if (!result.noIp) return tooManyResponse(result.retryAfter)
  return Response.json(
    { error: NO_CLIENT_IP },
    {
      status: 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(result.retryAfter) },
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
  req.responseHeaders.set('Cache-Control', 'no-store')
  if (result.noIp) throw new APIError(NO_CLIENT_IP, 503, null, true)
  throw new APIError(TOO_MANY_REQUESTS, 429, null, true)
}
