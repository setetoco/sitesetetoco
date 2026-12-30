import type { Payload } from 'payload'

import { CARD_PAUSE_SECONDS } from '@/lib/checkout/cardMessages'
import { safeErrorFields } from '@/lib/safeErrorFields'

import { clientIp } from './clientIp'
import { alarmOwner, LIMITS, type LimitName, limiterFor, rateLimitsOff } from './index'

/**
 * O teto de recusas do cartão (decisão 4 da parte 6, que substitui os números da D-0044), contra
 * robô testando cartão roubado:
 * - a conta pausa o cartão na 3ª recusa numa hora; o IP, na 10ª (muitas clientes dividem o IP
 *   da operadora no celular). A pausa dura `CARD_PAUSE_SECONDS` a partir da recusa que atingiu
 *   o teto; o Pix segue. Só recusas pausam;
 * - cada pagamento com cartão entra num contador de pagamentos em curso antes de ir ao Mercado
 *   Pago (`reserveCardAttempt`, `cardInFlight`) e sai dele no fim (`finishCardAttempt`): com as
 *   recusas mais os em curso acima do teto, o pagamento novo nem vai ao MP (pedidos ao mesmo
 *   tempo da mesma conta não passam do teto). Sem pausa, isso é "pagamento em andamento". Na conta, os em curso
 *   da conta; no IP, os da conta neste IP (P-1196), somados às recusas do IP inteiro: as contas
 *   que dividem o IP não se barram pelos pagamentos umas das outras. O preço: no IP, contas
 *   diferentes pagando ao mesmo tempo podem passar um pouco do teto (cada uma vê só os seus em
 *   curso); o limite de pagamentos com cartão por IP (`paymentCard`) segura esse excesso. O
 *   contador dos em curso tem janela curta (10 min): um servidor que morre no meio não o deixa preso por 1 h;
 * - a recusa tardia (o desafio do 3DS, a análise ou a contingência que o MP recusa depois) chega
 *   sem o IP do pedido: conta só na conta (`countLateCardRefusal`);
 * - toda recusa conta também na loja inteira: passou de 15 numa hora, o dono é avisado (1 vez
 *   por hora), sem pausar ninguém.
 * Falha ao contar ou ler: deixa pagar e registra, nunca a chave (que tem a conta ou o IP).
 */

/**
 * Uma chave do teto: a das recusas (`key`) e a dos pagamentos em curso que somam com elas
 * (`inFlightKey`). No IP, os em curso são os desta conta neste IP (P-1196): quem divide o IP da
 * operadora no celular não recebe "pagamento em andamento" pelos cartões das outras contas, e as
 * recusas do IP seguem somando todas as contas.
 */
type CardKey = { name: LimitName; key: string; inFlightKey: string }

/** As chaves de um pedido: a conta e, se veio, o IP (sem IP, nunca uma chave única). */
function refusalKeys(headers: Headers | null, accountId: number): CardKey[] {
  const ip = headers ? clientIp(headers) : null
  const account = `conta:${accountId}`
  return [
    { name: 'cardRefusalsAccount', key: account, inFlightKey: account },
    ...(ip
      ? [{ name: 'cardRefusalsIp' as const, key: `ip:${ip}`, inFlightKey: `ip:${ip}:${account}` }]
      : []),
  ]
}

const logFailure = (what: string, error: unknown) =>
  console.error(`Teto de recusas do cartão: falha ao ${what}`, safeErrorFields(error))

/**
 * O cartão está pausado para esta conta ou este IP? Pausado: `{ ok: false, retryAfter }`, em
 * segundos. Falha ao ler: deixa pagar e registra.
 */
export async function cardPaused(
  payload: Payload,
  headers: Headers,
  accountId: number,
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  if (rateLimitsOff()) return { ok: true }
  try {
    const limiter = limiterFor(payload, 'cardPause')
    const found = await Promise.all(
      refusalKeys(headers, accountId).map(({ key }) => limiter.get(key)),
    )
    const waitMs = Math.max(
      0,
      ...found.map((res) => (res && res.consumedPoints >= 1 ? res.msBeforeNext : 0)),
    )
    return waitMs > 0 ? { ok: false, retryAfter: Math.ceil(waitMs / 1000) } : { ok: true }
  } catch (error) {
    logFailure('ler', error)
    return { ok: true }
  }
}

/** Um pagamento em curso contado numa chave, e até quando a janela dela vale. */
type InFlight = { key: string; until: number }

/** O que `reserveCardAttempt` contou: as chaves de recusa e os em curso; `null` sem limites. */
export type CardReservation = { keys: CardKey[]; inFlight: InFlight[] } | null

export type CardReserveResult =
  | { ok: true; reservation: CardReservation }
  /** `paused`: o cartão está pausado; senão, o excesso é de pagamentos ainda em curso. */
  | { ok: false; paused: boolean }

/** Recusas de agora na chave (0 se não há ou se a leitura falha, com registro). */
async function refusalsNow(payload: Payload, k: CardKey): Promise<number> {
  try {
    return (await limiterFor(payload, k.name).get(k.key))?.consumedPoints ?? 0
  } catch (error) {
    logFailure('ler', error)
    return 0
  }
}

/**
 * Conta este pagamento como em curso, na conta e no IP, antes de o cartão ir ao Mercado Pago.
 * As recusas mais os em curso (este incluído) passaram do teto em alguma chave: tira este da
 * conta e diz se o cartão está pausado ou se o excesso é de pagamentos em curso (a tela pede
 * para esperar, nunca "cartão pausado").
 */
export async function reserveCardAttempt(
  payload: Payload,
  headers: Headers,
  accountId: number,
): Promise<CardReserveResult> {
  if (rateLimitsOff()) return { ok: true, reservation: null }
  const keys = refusalKeys(headers, accountId)
  const counted = await Promise.allSettled(
    keys.map((k) => limiterFor(payload, 'cardInFlight').penalty(k.inFlightKey)),
  )
  const refusals = await Promise.all(keys.map((k) => refusalsNow(payload, k)))
  const inFlight: InFlight[] = []
  let over = false
  let atCeiling = false
  counted.forEach((result, i) => {
    const k = keys[i]!
    const points = LIMITS[k.name].points
    if (refusals[i]! >= points) atCeiling = true
    if (result.status === 'rejected') {
      logFailure('reservar', result.reason)
      if (refusals[i]! >= points) over = true
      return
    }
    inFlight.push({ key: k.inFlightKey, until: Date.now() + result.value.msBeforeNext })
    if (refusals[i]! + result.value.consumedPoints > points) over = true
  })
  if (!over) return { ok: true, reservation: { keys, inFlight } }
  await release(payload, inFlight)
  const paused = atCeiling || !(await cardPaused(payload, headers, accountId)).ok
  return { ok: false, paused }
}

/**
 * Tira os pagamentos do contador dos em curso: só na janela em que entraram e só se ainda há o
 * que tirar (senão a chave nasceria com -1, P-1184).
 */
async function release(payload: Payload, inFlight: InFlight[]): Promise<void> {
  const limiter = limiterFor(payload, 'cardInFlight')
  await Promise.all(
    inFlight.map(async ({ key, until }) => {
      if (Date.now() >= until) return
      try {
        const now = await limiter.get(key)
        if (!now || now.consumedPoints <= 0) return
        await limiter.reward(key)
      } catch (error) {
        logFailure('devolver', error)
      }
    }),
  )
}

/**
 * Fecha o pagamento em curso. Recusa do MP: conta a recusa (antes de sair dos em curso, para um
 * pagamento ao mesmo tempo nunca ver menos do que há); a chave que chegou ao teto pausa o cartão,
 * e a loja inteira conta mais uma. Devolve `true` se esta recusa pausou o cartão (a resposta dela
 * já avisa da pausa). Nunca lança.
 */
export async function finishCardAttempt(
  payload: Payload,
  reservation: CardReservation,
  refused: boolean,
): Promise<boolean> {
  if (!reservation) return false
  let paused = false
  if (refused) {
    const results = await Promise.all(reservation.keys.map((k) => countRefusal(payload, k)))
    paused = results.some(Boolean)
    await countStoreRefusal(payload)
  }
  await release(payload, reservation.inFlight)
  return paused
}

/** Mais uma recusa na chave; chegou ao teto, pausa o cartão. Devolve se pausou. Nunca lança. */
async function countRefusal(payload: Payload, k: CardKey): Promise<boolean> {
  let total: number
  try {
    total = (await limiterFor(payload, k.name).penalty(k.key)).consumedPoints
  } catch (error) {
    logFailure('contar', error)
    return false
  }
  if (total < LIMITS[k.name].points) return false
  try {
    await limiterFor(payload, 'cardPause').block(k.key, CARD_PAUSE_SECONDS)
    return true
  } catch (error) {
    logFailure('pausar', error)
    return false
  }
}

/**
 * A recusa tardia do cartão (o desafio do 3DS, a análise ou a contingência que o MP recusa
 * depois; `lateCardRefusal` em settle.ts), lida pelo aviso, pelo estado ou pela conferência, sem
 * o IP do pedido: conta só na conta da tentativa, e na loja inteira. Quem chama garante uma vez
 * por tentativa (a troca de `pending` para `failed`). Nunca lança.
 */
export async function countLateCardRefusal(payload: Payload, accountId: number): Promise<void> {
  if (rateLimitsOff()) return
  const [k] = refusalKeys(null, accountId)
  await countRefusal(payload, k!)
  await countStoreRefusal(payload)
}

const STORE_ALARM =
  'ALERTA: muitos cartões recusados na loja inteira (possível teste de cartões roubados)'

/** Mais uma recusa na loja inteira; passou do teto, o alarme ao dono (1 vez por hora). */
async function countStoreRefusal(payload: Payload): Promise<void> {
  let total: number
  try {
    total = (await limiterFor(payload, 'cardRefusalsStore').penalty('loja')).consumedPoints
  } catch (error) {
    logFailure('contar na loja', error)
    return
  }
  if (total > LIMITS.cardRefusalsStore.points) {
    await alarmOwner(payload, 'recusas-loja', STORE_ALARM)
  }
}
