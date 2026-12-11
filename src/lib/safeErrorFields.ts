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
 * O número do pedido que um log pode levar. Ele vem do visitante (campo do
 * "Acompanhar pedido", URL da tela do pedido): só de 1 a 20 dígitos passam;
 * qualquer outro texto (um e-mail digitado no campo errado) vira `'invalid'`.
 */
export function safeOrderID(orderID: unknown): string {
  return typeof orderID === 'string' && /^\d{1,20}$/.test(orderID) ? orderID : 'invalid'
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
