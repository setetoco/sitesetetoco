import { normalizeTerm } from '@/lib/catalog/settings'

/**
 * Termos da busca, sem banco: o que o cliente digitou vira palavras para
 * comparar ("Vela de 7 dias para OGUN" → vela, 7, dias, ogun), e cada palavra
 * ganha os sinônimos do global "Catálogo".
 */

/** A busca só olha os primeiros 64 caracteres. */
export const MAX_QUERY_CHARS = 64

/** No máximo 6 palavras por busca. */
export const MAX_QUERY_WORDS = 6

/** Palavras que não ajudam a achar o produto ("vela de 7 dias" = "vela 7 dias"). */
export const STOPWORDS: ReadonlySet<string> = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'para',
  'pra',
  'com',
  'e',
  'o',
  'a',
  'os',
  'as',
  'em',
  'no',
  'na',
])

/** Tudo que não é letra nem número separa palavras (espaço, pontuação, `%`, `_`, `\`). */
const SEPARATOR = /[^\p{L}\p{N}]+/u

/** Letra solta não ajuda a achar; número solto sim ("vela 7 dias"). */
const isSingleLetter = (word: string) => word.length === 1 && !/\p{N}/u.test(word)

/** Até 6 palavras normalizadas, sem palavras vazias, letras soltas nem repetidas. */
export function searchTerms(q: string): string[] {
  const words = normalizeTerm(q.slice(0, MAX_QUERY_CHARS))
    .split(SEPARATOR)
    .filter((word) => word && !STOPWORDS.has(word) && !isSingleLetter(word))
  return [...new Set(words)].slice(0, MAX_QUERY_WORDS)
}

/**
 * Cada termo vira a lista dele + os sinônimos normalizados ("iemanja" →
 * iemanja, yemanja, janaina). Sinônimo de várias palavras entra inteiro
 * ("fio de contas"). Os grupos salvos não são validados de novo ao ler, então
 * termo vazio sai e nada se repete; grupo com menos de 2 termos diferentes
 * não acrescenta nada.
 */
export function expandSynonyms(terms: string[], groups: string[][]): string[][] {
  const cleanGroups = groups.map((group) => group.map(normalizeTerm).filter(Boolean))
  return terms.map((term) => [
    ...new Set([term, ...cleanGroups.filter((group) => group.includes(term)).flat()]),
  ])
}
