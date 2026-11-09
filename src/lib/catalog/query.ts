import type { CatalogQuery, SortKey } from './params'
import type { PriceRange } from './settings'
import type { CatalogData, CatalogFilterItem, CatalogItem, FacetKey } from './types'

/**
 * Filtro, contagens, ordenação e paginação do catálogo. Puro: roda no servidor
 * e na gaveta do celular ("Ver N produtos"). OU dentro do grupo, E entre
 * grupos; cada contagem usa os outros filtros, nunca o próprio (padrão de
 * facetas). A busca (`q`) chega pronta em `relevance`.
 */

/** Produtos por página (o do protótipo). */
export const PAGE_SIZE = 12

type FacetOption = {
  slug: string
  title: string
  count: number
  checked: boolean
  disabled: boolean
}

export type FacetGroup = {
  key: FacetKey
  legend: 'Categoria' | 'Linha' | 'Finalidade' | 'Material'
  options: FacetOption[]
}

type Choice = { count: number; checked: boolean; disabled: boolean }

/** `T`: o produto inteiro (servidor) ou a lista enxuta da gaveta. */
export type CatalogResult<T extends CatalogFilterItem = CatalogItem> = {
  items: T[]
  total: number
  page: number
  pageCount: number
  outOfRange: boolean
  groups: FacetGroup[]
  prices: (PriceRange & Choice)[]
  inStock: Choice
}

type Options = {
  ranges: PriceRange[]
  /** Página da categoria: só os produtos dela, sem o grupo Categoria. */
  base?: { categoria: string }
  /** Resultado da busca: id → nota. Só esses ids entram. */
  relevance?: Map<number, number>
}

const GROUPS: { key: FacetKey; legend: FacetGroup['legend'] }[] = [
  { key: 'categoria', legend: 'Categoria' },
  { key: 'linha', legend: 'Linha' },
  { key: 'finalidade', legend: 'Finalidade' },
  { key: 'material', legend: 'Material' },
]

/** Filtro deixado de fora na hora de contar as opções dele. */
type Skip = FacetKey | 'preco' | 'emEstoque'

const inRange = (cents: number, { minCents, maxCents }: PriceRange) =>
  cents > minCents && (maxCents === null || cents <= maxCents)

function matches(
  item: CatalogFilterItem,
  query: CatalogQuery,
  range: PriceRange | undefined,
  skip?: Skip,
): boolean {
  for (const { key } of GROUPS) {
    if (key === skip || query[key].length === 0) continue
    if (!query[key].some((slug) => item.terms[key].includes(slug))) return false
  }
  if (skip !== 'preco' && range && !inRange(item.cents, range)) return false
  if (skip !== 'emEstoque' && query.emEstoque && !item.inStock) return false
  return true
}

/** Zero desabilita, menos o que já está marcado (para poder desmarcar). */
const choice = (count: number, checked: boolean): Choice => ({
  count,
  checked,
  disabled: count === 0 && !checked,
})

const newest = (a: CatalogFilterItem, b: CatalogFilterItem) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt)

const soldOutLast = (a: CatalogFilterItem, b: CatalogFilterItem) =>
  Number(!a.inStock) - Number(!b.inStock)

/**
 * Esgotados no fim; depois a chave; desempate por `id` (paginação estável).
 * Relevância com busca: mais parecido primeiro; depois disponíveis antes de
 * esgotados; desempate por `id`.
 */
function compare(sort: SortKey, relevance?: Map<number, number>) {
  if (relevance && sort === 'relevancia') {
    const score = (item: CatalogFilterItem) => relevance.get(item.id) ?? 0
    return (a: CatalogFilterItem, b: CatalogFilterItem) =>
      score(b) - score(a) || soldOutLast(a, b) || a.id - b.id
  }
  const byKey = (a: CatalogFilterItem, b: CatalogFilterItem) => {
    if (sort === 'menor-preco') return a.cents - b.cents
    if (sort === 'maior-preco') return b.cents - a.cents
    return newest(a, b)
  }
  return (a: CatalogFilterItem, b: CatalogFilterItem) =>
    soldOutLast(a, b) || byKey(a, b) || a.id - b.id
}

export function runCatalogQuery<T extends CatalogFilterItem = CatalogItem>(
  data: { items: T[]; lists: CatalogData['lists'] },
  query: CatalogQuery,
  opts: Options,
): CatalogResult<T> {
  const { base, relevance } = opts
  const pool = data.items.filter(
    (item) =>
      (!base || item.terms.categoria.includes(base.categoria)) &&
      (!relevance || relevance.has(item.id)),
  )
  const range = opts.ranges.find(({ id }) => id === query.preco)
  const countWhere = (skip: Skip, test: (item: T) => boolean) =>
    pool.filter((item) => test(item) && matches(item, query, range, skip)).length

  // Opção (ou faixa) sem produto na base some; a marcada fica, para poder desmarcar.
  const groups: FacetGroup[] = []
  for (const { key, legend } of GROUPS) {
    if (key === 'categoria' && base) continue
    const options = data.lists[key]
      .filter(
        ({ slug }) =>
          query[key].includes(slug) || pool.some((item) => item.terms[key].includes(slug)),
      )
      .map(({ slug, title }) => ({
        slug,
        title,
        ...choice(
          countWhere(key, (item) => item.terms[key].includes(slug)),
          query[key].includes(slug),
        ),
      }))
    if (options.length > 0) groups.push({ key, legend, options })
  }

  const prices = opts.ranges
    .filter((r) => r.id === query.preco || pool.some((item) => inRange(item.cents, r)))
    .map((r) => ({
      ...r,
      ...choice(
        countWhere('preco', (item) => inRange(item.cents, r)),
        r.id === query.preco,
      ),
    }))
  const inStock = choice(
    countWhere('emEstoque', (item) => item.inStock),
    query.emEstoque,
  )

  const found = pool.filter((item) => matches(item, query, range))
  const total = found.length
  const page = Math.max(1, query.pagina)
  // Sem resultado há 1 página (o vazio com saída); pedir outra é página inexistente (404).
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const outOfRange = page > pageCount
  const items = outOfRange
    ? []
    : found.sort(compare(query.ordem, relevance)).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return { items, total, page, pageCount, outOfRange, groups, prices, inStock }
}
