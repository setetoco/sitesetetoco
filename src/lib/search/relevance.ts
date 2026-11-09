import type { Payload } from 'payload'

import { searchProductIds } from './query'
import { expandSynonyms } from './terms'

/**
 * A busca da loja, uma fonte só (`/shop?q=` e as sugestões do cabeçalho):
 * termos (`searchTerms`) → sinônimos do global "Catálogo" → índice. Devolve
 * id → nota, que vai como `relevance` para o `runCatalogQuery` (só esses ids
 * entram, o mais parecido primeiro).
 */
export function searchRelevance(
  payload: Payload,
  terms: string[],
  synonyms: string[][],
): Promise<Map<number, number>> {
  return searchProductIds(payload, expandSynonyms(terms, synonyms))
}
