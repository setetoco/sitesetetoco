import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { StoreImageData } from '@/components/store/StoreImage'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import { getCatalog } from '@/lib/catalog/load'
import { runCatalogQuery } from '@/lib/catalog/query'
import { queryFor } from '@/lib/catalog/route'

import { searchRelevance } from './relevance'
import { searchTerms } from './terms'

/** No máximo tantos produtos na paleta de busca do cabeçalho. */
const MAX_SUGGESTIONS = 5

/** Produto da paleta: só o que ela mostra (sem id nem dado interno). */
type Suggestion = {
  slug: string
  title: string
  /** Preço em centavos; com variação, o menor ("a partir de"). */
  cents: number
  priceFrom: boolean
  image?: StoreImageData
}

/** `total`: os achados da `/shop?q=` (o "Ver todos os N resultados"). */
export type SearchSuggestions = { total: number; items: Suggestion[] }

/** Busca que vale a ida ao banco: alguma palavra com 2+ caracteres. */
const isWorthSearching = (terms: string[]) => terms.some((term) => term.length >= 2)

/**
 * Sugestões da busca: o mesmo caminho da `/shop?q=` (catálogo publicado e
 * cacheado, `searchRelevance`, `runCatalogQuery` na ordem "relevância": mais
 * parecido, depois disponíveis, depois id), então o total e os 5 primeiros
 * batem com a página. `q` já validado e cortado em 64 (a rota). Menos de 2
 * letras úteis → vazio, sem ir ao banco. Lança se a leitura falhar.
 */
export async function searchSuggestions(q: string): Promise<SearchSuggestions> {
  const terms = searchTerms(q)
  if (!isWorthSearching(terms)) return { total: 0, items: [] }

  const [data, settings, payload] = await Promise.all([
    getCatalog(),
    getCatalogSettings(),
    getPayload({ config: configPromise }),
  ])
  const relevance = await searchRelevance(payload, terms, settings.synonyms)
  // `q` lido como a `/shop` o lê: sem filtro, ordem "relevância", página 1
  const query = queryFor({ data, settings }, { q }, true)
  const { total, items } = runCatalogQuery(data, query, { ranges: settings.ranges, relevance })

  return {
    total,
    items: items.slice(0, MAX_SUGGESTIONS).map(({ slug, title, cents, hasVariants, image }) => ({
      slug,
      title,
      cents,
      priceFrom: hasVariants,
      ...(image ? { image } : {}),
    })),
  }
}
