import { normalizePhrase, WORD_SEPARATOR } from '@/lib/catalog/settings'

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
    // NFC: o acento decomposto (o + ◌́) não é letra e separaria a palavra
    for (const original of source.normalize('NFC').split(WORD_SEPARATOR)) {
      spellings.get(normalizePhrase(original))?.add(original.toLocaleLowerCase('pt-BR'))
    }
  }
  return words
    .map((word) => {
      const found = spellings.get(word)
      return found?.size === 1 ? [...found][0]! : word
    })
    .join(' ')
}
