import type { IconName } from '@/components/ui/icon'
import type { StoreImageData } from '@/lib/imageUsages'

/** Filtros do catálogo, com o nome que vai na URL (`?linha=ogum`). */
export type FacetKey = 'linha' | 'finalidade' | 'material' | 'categoria'

/** Opção de um filtro: Orixá, finalidade, material ou categoria. */
export type Taxonomy = { slug: string; title: string }

/** Produto à venda, com o que o cartão e os filtros precisam. */
export type CatalogItem = {
  id: number
  slug: string
  title: string
  /** "A partir de" em centavos (`lowestPriceCents`). */
  cents: number
  hasVariants: boolean
  /** Sem variação: estoque > 0. Com variação: alguma variação à venda com estoque > 0. */
  inStock: boolean
  createdAt: string
  /** Nome da 1ª categoria do produto. */
  categoryTitle?: string
  /** Desenho da 1ª categoria (o substituto da foto). */
  categoryIcon?: IconName
  /** Nome da 1ª linha (Orixá) do produto, na ordem dele. */
  line?: string
  /** 1ª foto da galeria (já no Cloudinary). */
  image?: StoreImageData
  /** Slugs de cada filtro a que o produto pertence. */
  terms: Record<FacetKey, string[]>
}

/**
 * O que filtro e contagem usam do produto: a lista enxuta que a gaveta do
 * celular recebe para calcular "Ver N produtos" (sem foto nem nome).
 */
export type CatalogFilterItem = Pick<
  CatalogItem,
  'id' | 'cents' | 'inStock' | 'createdAt' | 'terms'
>

/** O catálogo publicado e as opções de cada filtro, na ordem do cadastro. */
export type CatalogData = { items: CatalogItem[]; lists: Record<FacetKey, Taxonomy[]> }
