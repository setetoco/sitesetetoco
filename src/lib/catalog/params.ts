import { z } from 'zod'

import type { PriceRange } from './settings'
import type { CatalogData, FacetKey } from './types'

/**
 * O endereço é a fonte da verdade do catálogo: filtros, ordem e página vivem
 * na query string (link no WhatsApp e botão Voltar funcionam). Puro: roda no
 * servidor e no navegador.
 */

export type SortKey = 'relevancia' | 'menor-preco' | 'maior-preco'

export type CatalogQuery = {
  linha: string[]
  finalidade: string[]
  material: string[]
  categoria: string[]
  /** Id da faixa de preço (`ate-50`, `50-100`…). */
  preco: string | null
  emEstoque: boolean
  ordem: SortKey
  pagina: number
  q: string | null
}

type SearchParams = Record<string, string | string[] | undefined>

const FACETS: FacetKey[] = ['categoria', 'linha', 'finalidade', 'material']
const DEFAULT_SORT: SortKey = 'relevancia'
const IN_STOCK = 'em-estoque'
/** A busca provisória vira um `ILIKE` por palavra: termo longo pesa no banco (a 7B baixa para 64). */
const MAX_QUERY_LENGTH = 100

const first = (value: unknown) => (Array.isArray(value) ? value[0] : value)

/** Parâmetro repetido (`?linha=ogum&linha=oxum`) → lista; ausente → vazia. */
const many = z
  .preprocess(
    (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
    z.array(z.string()),
  )
  .catch([])
/** Parâmetro de valor único: vale o primeiro. */
const one = z.preprocess(first, z.string()).optional().catch(undefined)

/** Forma dos parâmetros; valor fora do esquema cai no padrão, nunca lança. */
const paramsSchema = z.object({
  q: one,
  categoria: many,
  linha: many,
  finalidade: many,
  material: many,
  preco: one,
  disp: many,
  ordem: z
    .preprocess(first, z.enum(['relevancia', 'menor-preco', 'maior-preco']))
    .catch(DEFAULT_SORT),
  /** Só "2", "3"…: sem zero à esquerda, decimal, sinal ou expoente. */
  pagina: z
    .preprocess(
      first,
      z
        .string()
        .regex(/^[1-9]\d{0,8}$/)
        .transform(Number),
    )
    .catch(1),
})

/** Lê o endereço; slug, faixa, ordem ou `disp` desconhecidos são ignorados; `q` é cortado em 100. */
export function parseCatalogParams(
  params: SearchParams,
  ctx: { lists: CatalogData['lists']; ranges: PriceRange[]; allowCategory: boolean },
): CatalogQuery {
  const parsed = paramsSchema.safeParse(params)
  const raw = parsed.success ? parsed.data : paramsSchema.parse({})

  /** Só slugs cadastrados, na ordem do cadastro, sem repetir. */
  const known = (key: FacetKey) => {
    const wanted = new Set(raw[key])
    return ctx.lists[key].filter(({ slug }) => wanted.has(slug)).map(({ slug }) => slug)
  }
  const q = raw.q?.trim().slice(0, MAX_QUERY_LENGTH).trimEnd()

  return {
    linha: known('linha'),
    finalidade: known('finalidade'),
    material: known('material'),
    categoria: ctx.allowCategory ? known('categoria') : [],
    preco: ctx.ranges.some(({ id }) => id === raw.preco) ? (raw.preco ?? null) : null,
    emEstoque: raw.disp.includes(IN_STOCK),
    ordem: raw.ordem,
    pagina: raw.pagina,
    q: q ? q : null,
  }
}

/**
 * Endereço canônico: ordem fixa dos parâmetros, padrão omitido. Mudar
 * qualquer coisa além da página volta para a página 1.
 */
export function catalogHref(
  path: string,
  query: CatalogQuery,
  change: Partial<CatalogQuery> = {},
): string {
  const defined = Object.fromEntries(
    Object.entries(change).filter(([, value]) => value !== undefined),
  ) as Partial<CatalogQuery>
  const resetsPage = Object.keys(defined).some((key) => key !== 'pagina')
  const next: CatalogQuery = {
    ...query,
    ...(resetsPage ? { pagina: 1 } : {}),
    ...defined,
  }

  const search = new URLSearchParams()
  if (next.q) search.append('q', next.q)
  for (const key of FACETS) for (const slug of next[key]) search.append(key, slug)
  if (next.preco) search.append('preco', next.preco)
  if (next.emEstoque) search.append('disp', IN_STOCK)
  if (next.ordem !== DEFAULT_SORT) search.append('ordem', next.ordem)
  if (next.pagina > 1) search.append('pagina', String(next.pagina))

  const qs = search.toString()
  return qs ? `${path}?${qs}` : path
}

/**
 * Todos os filtros vazios; busca e ordem ficam (como o `clearAll` do
 * protótipo). Base do "Limpar filtros", do "Limpar tudo" e do vazio.
 */
export const NO_FILTERS: Partial<CatalogQuery> = {
  linha: [],
  finalidade: [],
  material: [],
  categoria: [],
  preco: null,
  emEstoque: false,
}

/** Valores ativos, não grupos: Ogum + Oxum + "Até R$ 50" = 3 (busca e ordem não contam). */
export function activeFilterCount(query: CatalogQuery): number {
  return (
    FACETS.reduce((sum, key) => sum + query[key].length, 0) +
    Number(query.preco !== null) +
    Number(query.emEstoque)
  )
}

/** Algum filtro, busca ou ordem fora do padrão (a página não conta). */
export function isFiltered(query: CatalogQuery): boolean {
  return (
    FACETS.some((key) => query[key].length > 0) ||
    query.preco !== null ||
    query.emEstoque ||
    query.ordem !== DEFAULT_SORT ||
    query.q !== null
  )
}
