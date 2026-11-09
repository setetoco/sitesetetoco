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

/** Palavra que conta na busca: não vazia, não "de/da/para…", não letra solta. */
const countsAsWord = (word: string) => word !== '' && !STOPWORDS.has(word) && !isSingleLetter(word)

/** Palavras de um texto, separadas e filtradas como a busca (mantém repetidas e a ordem). */
const wordsOf = (text: string) => normalizeTerm(text).split(SEPARATOR).filter(countsAsWord)

/** Até 6 palavras normalizadas, sem palavras vazias, letras soltas nem repetidas. */
export function searchTerms(q: string): string[] {
  return [...new Set(wordsOf(q.slice(0, MAX_QUERY_CHARS)))].slice(0, MAX_QUERY_WORDS)
}

/**
 * Frase pronta para comparar com o texto do produto: minúsculas, sem acento,
 * e cada sequência de pontuação ou espaço vira um espaço só ("Pomba-gira" →
 * "pomba gira"). As palavras vazias ficam, porque o texto do produto as tem
 * ("fio de contas"). O texto indexado deve passar pela mesma função.
 */
export function normalizePhrase(text: string): string {
  return normalizeTerm(text).split(SEPARATOR).filter(Boolean).join(' ')
}

/** Um termo de um grupo: as palavras que a busca veria nele e o grupo inteiro como frases. */
type SynonymEntry = { words: string[]; phrases: string[] }

/** Frase de grupo que vale como alternativa: tem ao menos uma palavra que conta ("de" sozinho não). */
const hasSearchWord = (phrase: string) => wordsOf(phrase).length > 0

/** Termos de todos os grupos, da frase mais longa para a mais curta (empate: ordem dos grupos). */
function synonymEntries(groups: string[][]): SynonymEntry[] {
  return groups
    .flatMap((group) => {
      const phrases = [...new Set(group.map(normalizePhrase).filter(hasSearchWord))]
      return group
        .map((term) => ({ words: wordsOf(term), phrases }))
        .filter(({ words }) => words.length > 0)
    })
    .sort((a, b) => b.words.length - a.words.length)
}

/**
 * Espera a saída de `searchTerms` (já normalizada, sem palavras vazias). Cada
 * termo vira um lugar da busca (um "E" na consulta). Uma sequência de termos
 * igual a um termo de grupo, separado do mesmo jeito ("fio de contas" → fio,
 * contas; "pomba-gira" → pomba, gira), vira UM lugar com o grupo inteiro como
 * frases normalizadas (["guia", "fio de contas", "colar"]). A frase mais longa
 * vence; empate fica com o primeiro grupo. Termo sem grupo fica sozinho.
 * Grupos salvos não são validados de novo ao ler: termo vazio ou só de
 * palavras vazias ("de") sai e nada se repete.
 */
export function expandSynonyms(terms: string[], groups: string[][]): string[][] {
  const entries = synonymEntries(groups)
  const slots: string[][] = []
  for (let i = 0; i < terms.length;) {
    const match = entries.find(({ words }) => words.every((word, j) => terms[i + j] === word))
    if (match) {
      slots.push([...match.phrases])
      i += match.words.length
    } else {
      slots.push([terms[i]])
      i += 1
    }
  }
  return slots
}
