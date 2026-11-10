import { normalizePhrase, normalizeTerm, WORD_SEPARATOR } from '@/lib/catalog/settings'

// A busca e o índice (src/plugins/search.ts) leem a frase normalizada daqui; a regra mora
// junto da validação do painel, que usa a mesma para não deixar "Pomba-gira" e "Pomba Gira" em dois grupos.
export { normalizePhrase }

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

/** Letra solta não ajuda a achar; número solto sim ("vela 7 dias"). */
const isSingleLetter = (word: string) => word.length === 1 && !/\p{N}/u.test(word)

/** Palavra que conta na busca: não vazia, não "de/da/para…", não letra solta. */
const countsAsWord = (word: string) => word !== '' && !STOPWORDS.has(word) && !isSingleLetter(word)

/** Palavras de um texto, separadas e filtradas como a busca (mantém repetidas e a ordem). */
const wordsOf = (text: string) => normalizeTerm(text).split(WORD_SEPARATOR).filter(countsAsWord)

/** Até 6 palavras normalizadas, sem palavras vazias, letras soltas nem repetidas. */
export function searchTerms(q: string): string[] {
  return [...new Set(wordsOf(q.slice(0, MAX_QUERY_CHARS)))].slice(0, MAX_QUERY_WORDS)
}

/**
 * `q` que vira busca: alguma palavra que conta ("a 7" → 7; "de", "v" → nada).
 * A regra única da `/shop?q=` e da paleta do cabeçalho: a paleta consulta
 * sempre que a página buscaria, então "Nada encontrado" nela nunca contradiz o Enter.
 */
export const isSearch = (q: string | null): q is string => q !== null && searchTerms(q).length > 0

/**
 * Um lugar da busca (um "E" na consulta): `typed` é o que o cliente digitou
 * (o termo solto, ou a frase normalizada do termo de grupo que casou) e
 * `synonyms` o que o grupo acrescenta. A consulta trata os dois de jeitos
 * diferentes: o digitado casa por pedaço e semelhança; o acrescentado curto
 * (até 3 letras, "ode"), só como palavra inteira.
 */
export type SearchSlot = { typed: string; synonyms: string[] }

/** Um termo de um grupo: as palavras que a busca veria nele, a frase dele e o grupo inteiro como frases. */
type SynonymEntry = { words: string[]; phrase: string; phrases: string[] }

/** Frase de grupo que vale como alternativa: tem ao menos uma palavra que conta ("de" sozinho não). */
const hasSearchWord = (phrase: string) => wordsOf(phrase).length > 0

/** Termos de todos os grupos, da frase mais longa para a mais curta (empate: ordem dos grupos). */
function synonymEntries(groups: string[][]): SynonymEntry[] {
  return groups
    .flatMap((group) => {
      const phrases = [...new Set(group.map(normalizePhrase).filter(hasSearchWord))]
      return group
        .map((term) => ({ words: wordsOf(term), phrase: normalizePhrase(term), phrases }))
        .filter(({ words }) => words.length > 0)
    })
    .sort((a, b) => b.words.length - a.words.length)
}

/**
 * Espera a saída de `searchTerms` (já normalizada, sem palavras vazias). Cada
 * termo vira um lugar da busca (um "E" na consulta). Uma sequência de termos
 * igual a um termo de grupo, separado do mesmo jeito ("fio de contas" → fio,
 * contas; "pomba-gira" → pomba, gira), vira UM lugar: a frase casada como
 * `typed` e o resto do grupo, normalizado, como `synonyms` ({ typed: "fio de
 * contas", synonyms: ["guia", "colar"] }). A frase mais longa vence; empate
 * fica com o primeiro grupo. Termo sem grupo fica sozinho, sem sinônimos.
 * Grupos salvos não são validados de novo ao ler: termo vazio ou só de
 * palavras vazias ("de") sai e nada se repete.
 */
export function expandSynonyms(terms: string[], groups: string[][]): SearchSlot[] {
  const entries = synonymEntries(groups)
  const slots: SearchSlot[] = []
  for (let i = 0; i < terms.length;) {
    const match = entries.find(({ words }) => words.every((word, j) => terms[i + j] === word))
    if (match) {
      slots.push({
        typed: match.phrase,
        synonyms: match.phrases.filter((phrase) => phrase !== match.phrase),
      })
      i += match.words.length
    } else {
      slots.push({ typed: terms[i]!, synonyms: [] })
      i += 1
    }
  }
  return slots
}
