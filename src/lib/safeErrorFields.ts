/** Só rótulo curto de máquina (`TypeError`, `22003`, `EENVELOPE`): texto livre não passa. */
const label = (value: unknown) =>
  typeof value === 'string' && /^\w{1,40}$/.test(value) ? value : undefined

/**
 * O que um log pode dizer de um erro sem levar dado pessoal: o nome e o código
 * (`code` do próprio erro, como no nodemailer, ou `cause.code`, onde fica o do
 * Postgres). Nunca a `message`: a do banco repete os parâmetros da consulta e
 * a do nodemailer traz o endereço.
 */
export function safeErrorFields(error: unknown): { errorName?: string; code?: string } {
  const { name, code, cause } = (error ?? {}) as {
    name?: unknown
    code?: unknown
    cause?: { code?: unknown } | null
  }
  return { errorName: label(name), code: label(code) ?? label(cause?.code) }
}
