import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import type { SQL } from '@payloadcms/db-postgres/drizzle'
import type { Payload } from 'payload'

import { type SearchSlot, STOPWORDS } from './terms'

/**
 * Consulta tolerante sobre o índice de busca (coleção `search`, src/plugins/search.ts).
 * Recebe a saída de `expandSynonyms`: cada lugar é um "E", e dentro do lugar basta
 * uma das alternativas (o digitado ou um sinônimo, já normalizados como o
 * `searchText`). Uma alternativa casa se está dentro do texto (`ILIKE`) ou se parece
 * com um trecho dele (`word_similarity` do pg_trgm ≥ 0,4: "ogun" acha "ogum").
 * Número, e sinônimo acrescentado de até 3 letras, só casam como palavra inteira
 * ("7" acha "7 dias", não "17"; o "ode" de Oxóssi acha "Odé", não "pode" nem
 * "modelo"). O que o cliente digitou nunca perde o pedaço ("ve" acha "vela"; "ode"
 * digitado acha "pode"). Só entram os produtos publicados e fora da lixeira: o
 * índice só tem esses.
 */

/** Semelhança mínima para uma alternativa casar sem estar inteira no texto. */
const MIN_SIMILARITY = 0.4

/** Sinônimo acrescentado com até tantas letras só casa inteiro (pedaço ou semelhança acharia demais). */
const SHORT_TERM_CHARS = 3

/** Uma alternativa do lugar: o texto e se foi o cliente que o digitou. */
type Alternative = { text: string; typed: boolean }

/** As alternativas de um lugar, sem as vazias: o digitado primeiro, depois os sinônimos. */
const alternativesOf = ({ typed, synonyms }: SearchSlot): Alternative[] =>
  [{ text: typed, typed: true }, ...synonyms.map((text) => ({ text, typed: false }))].filter(
    ({ text }) => text.trim() !== '',
  )

/** Semelhança mínima para uma palavra do índice virar "Você quis dizer". */
const MIN_SUGGESTION_SIMILARITY = 0.3

/** No máximo tantos produtos por busca. */
const MAX_RESULTS = 200

/** `%`, `_` e `\` valem como texto no `ILIKE` (com `ESCAPE '\'`). */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

const isNumber = (text: string) => /^\d+$/.test(text)

/** Só inteira, entre espaços ou nas pontas: número, e sinônimo acrescentado curto. */
const wholeWordOnly = ({ text, typed }: Alternative) =>
  isNumber(text) || (!typed && text.length <= SHORT_TERM_CHARS)

/** Nota da alternativa no produto: 1 se está no texto; senão, a semelhança (inteira ou nada: 0). */
function alternativeScore(alternative: Alternative): SQL {
  const { text } = alternative
  if (wholeWordOnly(alternative)) {
    // o texto ganha um espaço em cada ponta: a palavra inteira é sempre " 7 " ou " ode "
    // (ILIKE com escape, nunca regex: a alternativa pode trazer qualquer caractere)
    return sql`case when (' ' || s.search_text || ' ') ilike ${`% ${escapeLike(text)} %`} escape '\\'
      then 1 else 0 end`
  }
  return sql`case when s.search_text ilike ${`%${escapeLike(text)}%`} escape '\\' then 1
    else word_similarity(${text}, s.search_text) end`
}

/** Nota do lugar: a melhor das alternativas (`real`, como a do `word_similarity`). */
const slotScore = (alternatives: Alternative[]) =>
  sql`greatest(${sql.join(alternatives.map(alternativeScore), sql`, `)})::real`

/**
 * Id do produto → nota de 0 a 1 (média dos lugares), da maior para a menor
 * (empate: menor id primeiro), até 200 produtos. Todo lugar precisa casar.
 * Busca vazia não vai ao banco e não acha nada.
 */
export async function searchProductIds(
  payload: Payload,
  slots: SearchSlot[],
): Promise<Map<number, number>> {
  const filled = slots.map(alternativesOf).filter((alternatives) => alternatives.length > 0)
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

/**
 * "Você quis dizer": cada termo (saída de `searchTerms`) vira a palavra do
 * índice mais parecida (`word_similarity` ≥ 0,3; empate: ordem alfabética),
 * na ordem digitada. Número só fica se estiver no índice como está; palavra
 * vazia ("de", "da"…) e letra solta nunca são sugeridas. Algum termo sem
 * palavra parecida, ou a sugestão igual ao que foi digitado → `null`. Sem
 * termos não vai ao banco.
 */
export async function suggestTerm(payload: Payload, terms: string[]): Promise<string | null> {
  const typed = terms.filter((term) => term.trim() !== '')
  if (typed.length === 0) return null

  // a posição vem do índice do array, o termo vai sempre como parâmetro
  const values = sql.join(
    typed.map((term, i) => sql`(${i}::int, ${term}::text)`),
    sql`, `,
  )
  const stopwords = sql.join(
    [...STOPWORDS].map((word) => sql`${word}`),
    sql`, `,
  )
  const { rows } = await (payload.db as unknown as PostgresAdapter).drizzle.execute<{
    pos: number
    word: string
  }>(sql`
    with words as (
      select distinct regexp_split_to_table(s.search_text, ' ') as word
      from search s
      join search_rels r on r.parent_id = s.id and r.path = 'doc'
      where r.products_id is not null
    ),
    typed (pos, term) as (values ${values})
    select distinct on (pos) pos, word
    from typed cross join words
    where case
      when term ~ '^[0-9]+$' then word = term
      else word !~ '^[0-9]+$'
        and length(word) > 1
        and word not in (${stopwords})
        and word_similarity(term, word) >= ${MIN_SUGGESTION_SIMILARITY}::real
    end
    order by pos, word_similarity(term, word) desc, word asc
  `)
  if (rows.length !== typed.length) return null

  const suggestion = [...rows]
    .sort((a, b) => Number(a.pos) - Number(b.pos))
    .map(({ word }) => word)
    .join(' ')
  return suggestion === typed.join(' ') ? null : suggestion
}
