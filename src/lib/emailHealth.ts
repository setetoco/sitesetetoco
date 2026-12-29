import type { Payload } from 'payload'

import { alarmOwner, LIMITS, limiterFor } from './rateLimit'
import { safeErrorFields } from './safeErrorFields'

/**
 * Como andam os e-mails da loja, que saem todos pelo Resend (`src/lib/email.ts`): quantos saíram
 * no dia e se o último envio falhou. Sem e-mail, a conta nova não recebe o código e não compra,
 * e os avisos ao dono saem pelo mesmo Resend: por isso o aviso vem antes do teto, e a falha
 * aparece no painel, que não depende de e-mail.
 *
 * Nada daqui lança: a contagem e a marca nunca derrubam o envio (quem envia espera por elas: com
 * o banco lento, a resposta a quem pediu o e-mail demora o mesmo tanto).
 */

/** A partir de quantos e-mails no dia o dono é avisado (escolha dele; o plano grátis manda 100). */
export const EMAIL_ALERT_AT = 80

/** O aviso do painel enquanto um envio falhou e nenhum deu certo depois (texto do dono). */
export const EMAIL_FAILURE_NOTICE =
  'A loja não conseguiu enviar um e-mail (código da conta, link de senha ou aviso). Enquanto isso durar, conta nova não confirma o e-mail e não compra. Confira a chave e a cota no painel do Resend.'

const NEAR_LIMIT = 'E-mails: a loja chegou perto do limite do dia do Resend'
const MARK = 'loja'

/**
 * O dia da cota do Resend: o dia do calendário em UTC, que vira à meia-noite de lá (21h de
 * Brasília), e não uma janela de 24 horas (documentação do Resend, "Email Quotas").
 */
export const resendDay = (now: number): string => new Date(now).toISOString().slice(0, 10)

function logFailure(payload: Payload, what: string, error: unknown): void {
  payload.logger.error({ msg: `E-mails: falha ao ${what}`, ...safeErrorFields(error) })
}

/**
 * Um envio deu certo, para `recipients` endereços (o Resend conta cada um): a marca de falha sai,
 * o dia conta e, a partir de `EMAIL_ALERT_AT`, o dono é avisado 1 vez nesse dia.
 */
export async function noteEmailSent(
  payload: Payload,
  recipients: number,
  now: number = Date.now(),
): Promise<void> {
  try {
    await limiterFor(payload, 'emailFailure').delete(MARK)
  } catch (error) {
    logFailure(payload, 'tirar a marca de envio que falhou', error)
  }
  try {
    const day = resendDay(now)
    const { consumedPoints } = await limiterFor(payload, 'emailsDay').penalty(day, recipients)
    if (consumedPoints >= EMAIL_ALERT_AT) {
      await alarmOwner(payload, 'emails-perto-do-limite', NEAR_LIMIT, {
        limit: 'emailDayAlert',
        key: day,
      })
    }
  } catch (error) {
    logFailure(payload, 'contar o envio do dia', error)
  }
}

/**
 * A falha diz que os e-mails da loja pararam? Não: as recusas daquele endereço ou daquela mensagem
 * (400, 422). Sim, todo o resto: a chave (401, 403, e a que não é uma chave válida, que responde
 * 400 e chega aqui com o código próprio de `failure`, em `email.ts`), a cota ou o ritmo (429), o
 * Resend fora (5xx), sem resposta no prazo ou sem rede (o código da falha não é um status) e a
 * resposta que a loja não espera (na dúvida, o dono fica sabendo; o envio seguinte que dá certo
 * tira a marca).
 */
export function marksEmailFailure(code: string | undefined): boolean {
  const status = /^http_(\d{3})$/.exec(code ?? '')?.[1]
  if (!status) return true
  const number = Number(status)
  return !(number === 400 || number === 422)
}

/** Um envio falhou com o código `code` (`cleanError`): se a falha é da loja, fica a marca. */
export async function noteEmailFailure(payload: Payload, code: string | undefined): Promise<void> {
  if (!marksEmailFailure(code)) return
  try {
    await limiterFor(payload, 'emailFailure').block(MARK, LIMITS.emailFailure.duration)
  } catch (error) {
    logFailure(payload, 'marcar o envio que falhou', error)
  }
}

/** Há um envio que falhou sem nenhum que deu certo depois? Sem conseguir ler: `false`, e o log. */
export async function emailFailing(payload: Payload): Promise<boolean> {
  try {
    return (await limiterFor(payload, 'emailFailure').get(MARK)) !== null
  } catch (error) {
    logFailure(payload, 'ler a marca de envio que falhou', error)
    return false
  }
}
