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

/**
 * Nome de campo, coluna, restrição ou tabela: começa por letra ou `_`, segue com letras, números,
 * `_` e ponto (`items.0.quantity`), até 63 (o limite de um nome no Postgres). Texto livre e
 * número solto (um CPF, um telefone) não passam.
 */
const fieldName = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z_][\w.]{0,62}$/.test(value) ? value : undefined

/** Campos recusados que um log leva de um erro de validação. */
const MAX_FIELDS = 10

/**
 * Os nomes do que um erro recusou, para o log dizer onde olhar sem levar valor: o caminho de cada
 * campo do erro de validação do Payload (`data.errors[].path`) e a coluna, a restrição e a tabela
 * do Postgres (no próprio erro ou em `cause`; só vêm em violação de restrição). Nunca a mensagem
 * nem o `detail`, que repetem o valor recusado.
 */
export function failedFields(error: unknown): {
  fields?: string[]
  column?: string
  constraint?: string
  table?: string
} {
  type Named = { column?: unknown; constraint?: unknown; table?: unknown }
  const own = (error ?? {}) as Named & { data?: { errors?: unknown } | null; cause?: Named | null }
  const errors = Array.isArray(own.data?.errors) ? (own.data.errors as unknown[]) : []
  const fields = errors
    .map((entry) => fieldName((entry as { path?: unknown } | null)?.path))
    .filter((path): path is string => path !== undefined)
    .slice(0, MAX_FIELDS)
  const column = fieldName(own.column) ?? fieldName(own.cause?.column)
  const constraint = fieldName(own.constraint) ?? fieldName(own.cause?.constraint)
  const table = fieldName(own.table) ?? fieldName(own.cause?.table)
  return {
    ...(fields.length > 0 ? { fields } : {}),
    ...(column ? { column } : {}),
    ...(constraint ? { constraint } : {}),
    ...(table ? { table } : {}),
  }
}

/**
 * O erro que pode subir para o `routeError` do Payload, que o loga inteiro (mensagem e pilha):
 * a mensagem é `msg`, e do original ficam só o nome e o código (`safeErrorFields`). A mensagem
 * do banco repete os parâmetros da consulta (o segredo do carrinho, CPF, e-mail, endereço) e
 * nunca chega ao log (P-1120). Sem `cause`: o log do pino junta a mensagem dela.
 */
export function cleanError(msg: string, error: unknown): Error {
  const { errorName, code } = safeErrorFields(error)
  return Object.assign(new Error(msg), {
    name: 'CleanError',
    ...(errorName ? { originalName: errorName } : {}),
    ...(code ? { code } : {}),
  })
}
