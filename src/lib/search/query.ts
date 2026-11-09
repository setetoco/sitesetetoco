import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import type { SQL } from '@payloadcms/db-postgres/drizzle'
import type { Payload } from 'payload'

/**
 * Consulta tolerante sobre o índice de busca (coleção `search`, src/plugins/search.ts).
 * Recebe a saída de `expandSynonyms`: cada lugar é um "E", e dentro do lugar basta
 * uma das alternativas (já normalizadas, como o `searchText`). Uma alternativa casa
 * se está dentro do texto (`ILIKE`) ou se parece com um trecho dele
 * (`word_similarity` do pg_trgm ≥ 0,4: "ogun" acha "ogum"). Número só casa inteiro
 * ("7" acha "7 dias", não "17"). Só entram os produtos publicados e fora da
 * lixeira: o índice só tem esses.
 */

/** Semelhança mínima para uma alternativa casar sem estar inteira no texto. */
const MIN_SIMILARITY = 0.4

/** No máximo tantos produtos por busca. */
const MAX_RESULTS = 200

/** `%`, `_` e `\` valem como texto no `ILIKE` (com `ESCAPE '\'`). */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

const isNumber = (text: string) => /^\d+$/.test(text)

/** Nota da alternativa no produto: 1 se está no texto; senão, a semelhança (número: 0). */
function alternativeScore(alternative: string): SQL {
  if (isNumber(alternative)) {
    return sql`case when s.search_text ~ ${`(^| )${alternative}( |$)`} then 1 else 0 end`
  }
  return sql`case when s.search_text ilike ${`%${escapeLike(alternative)}%`} escape '\\' then 1
    else word_similarity(${alternative}, s.search_text) end`
}

/** Nota do lugar: a melhor das alternativas (`real`, como a do `word_similarity`). */
const slotScore = (slot: string[]) =>
  sql`greatest(${sql.join(slot.map(alternativeScore), sql`, `)})::real`

/**
 * Id do produto → nota de 0 a 1 (média dos lugares), da maior para a menor
 * (empate: menor id primeiro), até 200 produtos. Todo lugar precisa casar.
 * Busca vazia não vai ao banco e não acha nada.
 */
export async function searchProductIds(
  payload: Payload,
  slots: string[][],
): Promise<Map<number, number>> {
  const filled = slots
    .map((slot) => slot.filter((alternative) => alternative.trim() !== ''))
    .filter((slot) => slot.length > 0)
  if (filled.length === 0) return new Map()

  // os nomes `slot_0`, `slot_1`… vêm da posição, nunca do texto do cliente
  const column = (i: number) => sql.raw(`slot_${i}`)
  const scores = sql.join(
    filled.map((slot, i) => sql`${slotScore(slot)} as ${column(i)}`),
    sql`, `,
  )
  const everySlotMatches = sql.join(
    filled.map((_, i) => sql`${column(i)} >= ${MIN_SIMILARITY}::real`),
    sql` and `,
  )
  const average = sql`(${sql.join(
    filled.map((_, i) => column(i)),
    sql` + `,
  )}) / ${filled.length}::real`

  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
    id: number
    score: number
  }>(sql`
    select id, ${average} as score
    from (
      select r.products_id as id, ${scores}
      from search s
      join search_rels r on r.parent_id = s.id and r.path = 'doc'
      where r.products_id is not null
    ) as scored
    where ${everySlotMatches}
    order by score desc, id asc
    limit ${MAX_RESULTS}
  `)
  return new Map(rows.map(({ id, score }) => [id, Number(score)]))
}
