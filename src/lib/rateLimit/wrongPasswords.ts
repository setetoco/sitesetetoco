import type { Payload } from 'payload'

import { normalizeEmail } from '@/lib/auth/account'
import { safeErrorFields } from '@/lib/safeErrorFields'

import { alarmOwner, LIMITS, limiterFor, rateLimitsOff, storedKey } from './index'

/**
 * As senhas erradas numa conta, de todos os IPs juntos (decisão 8 da parte 6): o limite por IP e
 * por IP + e-mail (`login`, `loginEmail`) não vê quem tenta a senha de uma conta trocando de IP.
 * Cada tentativa de login conta pelo e-mail (`countLoginAttempt`, antes da senha); a que entra
 * devolve a sua (`forgetLoginAttempt`). Passou de `LIMITS.wrongPasswords` numa hora, o dono é
 * avisado (1 vez por hora); a conta nunca trava. No banco, só o resumo protegido. Falha ao contar:
 * deixa entrar e registra, sem o e-mail.
 */
const ALARM =
  'Muitas senhas erradas num mesmo e-mail na última hora, de vários IPs: aviso ao dono (a conta não trava)'

const keyOf = (email: string) => `conta:${normalizeEmail(email)}`

const logFailure = (what: string, error: unknown) =>
  console.error(`Senhas erradas: falha ao ${what}`, safeErrorFields(error))

export async function countLoginAttempt(payload: Payload, email: string): Promise<void> {
  if (rateLimitsOff()) return
  let total: number
  try {
    total = (await limiterFor(payload, 'wrongPasswords').penalty(keyOf(email))).consumedPoints
  } catch (error) {
    logFailure('contar', error)
    return
  }
  if (total > LIMITS.wrongPasswords.points) {
    // Qual e-mail: o começo da chave na tabela dos limites (o resumo protegido); nunca o e-mail.
    payload.logger.warn({
      msg: ALARM,
      chave: storedKey(payload, 'wrongPasswords', keyOf(email)).slice(0, KEY_SHOWN),
    })
    await alarmOwner(payload, 'senhas-erradas', ALARM)
  }
}

/** Quanto da chave vai ao log: o nome do limite e 12 letras do resumo. */
const KEY_SHOWN = 'wrongPasswords:'.length + 12

/** A tentativa entrou: não era senha errada. Janela vencida: nada a devolver (P-1184). */
export async function forgetLoginAttempt(payload: Payload, email: string): Promise<void> {
  if (rateLimitsOff()) return
  try {
    const limiter = limiterFor(payload, 'wrongPasswords')
    const key = keyOf(email)
    const spent = await limiter.get(key)
    if (!spent || spent.consumedPoints <= 0) return
    await limiter.reward(key)
  } catch (error) {
    logFailure('devolver', error)
  }
}
