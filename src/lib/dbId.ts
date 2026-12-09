/** O maior id do banco (coluna `integer` do Postgres): acima disso, a consulta falharia. */
export const MAX_DB_ID = 2_147_483_647

/**
 * Id do banco vindo de fora (endereço, formulário): só dígitos, sem zero à esquerda,
 * sinal ou decimal, de 1 ao maior id da coluna. Senão, `null` (nem chega ao banco).
 */
export function parseDbId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null
  const id = Number(value)
  return id <= MAX_DB_ID ? id : null
}
