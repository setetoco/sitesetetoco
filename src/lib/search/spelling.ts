import { normalizePhrase } from '@/lib/catalog/settings'

/**
 * Separa as palavras de um texto ainda com acento. É o `WORD_SEPARATOR` do
 * índice, mas a marca de acento (`\p{M}`) fica na palavra: o índice tira as
 * marcas antes de separar, então para ele um acento nunca separa, em qualquer
 * forma Unicode (decomposto, ou sem letra pronta: "o" + ponto embaixo + grave).
 */
const ACCENTED_WORD_SEPARATOR = /[^\p{L}\p{M}\p{N}]+/u

/**
 * "Você quis dizer" com a grafia do cadastro: cada palavra da sugestão (já
 * normalizada, como no índice: "micanga") volta a ser escrita como nas
 * `sources` (nomes de produtos e listas: "Miçanga" → "miçanga"), em
 * minúsculas. As palavras das fontes são separadas como o índice separa
 * (`normalizePhrase`). Grafias que só diferem em maiúscula/minúscula são a
 * mesma; duas grafias diferentes de verdade ("Ogum" e "Ogúm") ou nenhuma → a
 * palavra normalizada, como veio.
 */
export function restoreSpelling(suggestion: string, sources: string[]): string {
  const words = suggestion.split(' ')
  const spellings = new Map(words.map((word) => [word, new Set<string>()]))
  for (const source of sources) {
    for (const original of source.split(ACCENTED_WORD_SEPARATOR)) {
      // NFC: a mesma grafia, composta ou decomposta, conta como uma só
      const spelling = original.normalize('NFC').toLocaleLowerCase('pt-BR')
      spellings.get(normalizePhrase(original))?.add(spelling)
    }
  }
  return words
    .map((word) => {
      const found = spellings.get(word)
      return found?.size === 1 ? [...found][0]! : word
    })
    .join(' ')
}
