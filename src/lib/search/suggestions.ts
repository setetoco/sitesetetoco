import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { IconName } from '@/components/ui/icon'
import type { StoreImageData } from '@/lib/imageUsages'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import { getCatalog } from '@/lib/catalog/load'
import { runCatalogQuery } from '@/lib/catalog/query'
import { queryFor } from '@/lib/catalog/pageSetup'

import { searchRelevance } from './relevance'
import { isSearch, searchTerms } from './terms'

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
  /** Desenho da 1ª categoria: o substituto da miniatura sem foto. */
  categoryIcon?: IconName
}

/** `total`: os achados da `/shop?q=` (o "Ver todos os N resultados"). */
export type SearchSuggestions = { total: number; items: Suggestion[] }

/**
 * Sugestões da busca: o mesmo caminho da `/shop?q=` (catálogo publicado e
 * cacheado, `searchRelevance`, `runCatalogQuery` na ordem "relevância": mais
 * parecido, depois disponíveis, depois id), então o total e os 5 primeiros
 * batem com a página. `q` já validado e cortado em 64 (a rota). O que não é
 * busca para a página (`isSearch`: só palavras vazias ou letras soltas) →
 * vazio, sem ir ao banco. Lança se a leitura falhar.
 */
export async function searchSuggestions(q: string): Promise<SearchSuggestions> {
  if (!isSearch(q)) return { total: 0, items: [] }
  const terms = searchTerms(q)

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
    items: items
      .slice(0, MAX_SUGGESTIONS)
      .map(({ slug, title, cents, hasVariants, image, categoryIcon }) => ({
        slug,
        title,
        cents,
        priceFrom: hasVariants,
        ...(image ? { image } : {}),
        ...(categoryIcon ? { categoryIcon } : {}),
      })),
  }
}
