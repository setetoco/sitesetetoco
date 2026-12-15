import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'

/**
 * O código que confirma o e-mail da cliente (D-0047): 6 dígitos, digitados no próprio checkout.
 * No banco fica só o resumo (HMAC com o segredo do Payload e o id da conta): quem lê o banco não
 * tem o código, e o resumo de uma conta não vale para outra.
 */
const CODE_DIGITS = 6
/** Validade de um código. */
export const CODE_TTL_MS = 15 * 60_000
/** Tentativas por código: passou, só um código novo. */
export const CODE_MAX_ATTEMPTS = 5
/** Intervalo mínimo entre dois e-mails da conta para o mesmo endereço (código ou "já tem conta"). */
export const CODE_RESEND_INTERVAL_MS = 60_000
/**
 * E-mails da conta por endereço em 24 horas: ninguém enche a caixa de outra pessoa pelo cadastro,
 * e quem cria contas no e-mail dos outros para adivinhar códigos tem 5 códigos (25 palpites) por
 * dia. A dona que perdeu os códigos entra pelo "esqueci a senha", que também confirma o e-mail.
 */
export const ACCOUNT_EMAILS_PER_DAY = 5
export const ACCOUNT_EMAIL_WINDOW_MS = 24 * 60 * 60_000

export const CODE_PATTERN = /^\d{6}$/

export function newCode(): string {
  return String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0')
}

export function codeHash(secret: string, userID: number | string, code: string): string {
  return createHmac('sha256', secret).update(`${userID}:${code}`).digest('hex')
}

/** O código digitado bate com o resumo guardado (comparação de tempo constante). */
export function codeMatches(
  secret: string,
  userID: number | string,
  code: string,
  storedHash: string,
): boolean {
  const typed = Buffer.from(codeHash(secret, userID, code), 'hex')
  const stored = Buffer.from(storedHash, 'hex')
  return typed.length === stored.length && timingSafeEqual(typed, stored)
}
