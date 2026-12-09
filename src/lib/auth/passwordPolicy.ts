import { COMMON_PASSWORDS } from './commonPasswords'

/**
 * Senha mínima (D-0034; NIST SP 800-63B-4): 15 caracteres quando a senha é a única proteção (o
 * painel, sem 2 etapas ainda: P-1705), 8 na conta da cliente, até 64, sem senha comum nem o
 * próprio e-mail. Sem regra de composição (maiúscula, número, símbolo): o NIST não pede.
 */
const PASSWORD_MIN = { admin: 15, customer: 8 } as const
const PASSWORD_MAX = 64

/** Textos para a cliente (aprovados pelo dono em 09/12/2026). */
export const PASSWORD_MESSAGES = {
  tooShort: (min: number) => `A senha precisa ter pelo menos ${min} caracteres.`,
  tooLong: `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`,
  common: 'Essa senha é muito usada e fácil de adivinhar. Escolha outra.',
} as const

/**
 * O que há de errado com a senha, ou `null`. Conta cada ponto do Unicode como 1 caractere. O
 * tamanho vale na senha como veio e na normalizada (NFKC), porque a guardada é a que veio e um
 * caractere só pode virar vários na normalização ('ﷺ' vira 18); a lista e o e-mail comparam a
 * normalizada.
 */
export function passwordProblem(
  password: string,
  { admin, email }: { admin: boolean; email?: string | null },
): string | null {
  const normalized = password.normalize('NFKC')
  const lengths = [[...password].length, [...normalized].length]
  const min = admin ? PASSWORD_MIN.admin : PASSWORD_MIN.customer
  if (Math.min(...lengths) < min) return PASSWORD_MESSAGES.tooShort(min)
  if (Math.max(...lengths) > PASSWORD_MAX) return PASSWORD_MESSAGES.tooLong
  const lower = normalized.toLowerCase()
  const mail = email?.trim().toLowerCase()
  if (COMMON_PASSWORDS.has(lower)) return PASSWORD_MESSAGES.common
  if (mail && (lower === mail || lower === mail.split('@')[0])) return PASSWORD_MESSAGES.common
  return null
}
