import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import {
  DEFAULT_PRICE_LIMITS,
  priceRanges,
  validatePriceLimits,
  type PriceRange,
} from '@/lib/catalog/settings'
import { safeErrorFields } from '@/lib/safeErrorFields'

type CatalogSettings = { ranges: PriceRange[]; synonyms: string[][] }

/** Só o que a loja usa do global, cacheado com a tag `catalog` (o salvar do global limpa). */
const readCatalog = unstable_cache(
  async () => {
    const payload = await getPayload({ config: configPromise })
    const doc = await payload.findGlobal({ slug: 'catalog', depth: 0 })
    return {
      limits: (doc.priceLimits ?? []).map(({ value }) => value),
      synonyms: (doc.synonyms ?? []).map(({ terms }) => (terms ?? []).map(({ term }) => term)),
    }
  },
  ['catalog'],
  { tags: ['catalog'] },
)

/**
 * Faixas de preço e sinônimos do global "Catálogo". Vazio: faixas do protótipo
 * e nenhum sinônimo. Ilegível (erro ao ler ou limites inválidos gravados): o
 * mesmo padrão, com `console.error`, sem quebrar a loja. A falha fica fora do
 * cache, então a próxima leitura tenta o banco de novo.
 */
export async function getCatalogSettings(): Promise<CatalogSettings> {
  const fallback = { ranges: priceRanges(DEFAULT_PRICE_LIMITS), synonyms: [] }
  let catalog: Awaited<ReturnType<typeof readCatalog>>
  try {
    catalog = await readCatalog()
  } catch (error) {
    console.error(
      '[catalog] global "Catálogo" ilegível; usando as faixas padrão',
      safeErrorFields(error),
    )
    return fallback
  }
  if (catalog.limits.length === 0) return { ...fallback, synonyms: catalog.synonyms }
  const invalid = validatePriceLimits(catalog.limits)
  if (invalid !== true) {
    console.error(
      `[catalog] limites de preço inválidos no global "Catálogo" (${invalid}); usando as faixas padrão`,
    )
    return { ...fallback, synonyms: catalog.synonyms }
  }
  return { ranges: priceRanges(catalog.limits), synonyms: catalog.synonyms }
}
