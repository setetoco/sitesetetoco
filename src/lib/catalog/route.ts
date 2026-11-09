import { brand } from '@/lib/brand'

import { type CatalogQuery, parseCatalogParams } from './params'
import type { PriceRange } from './settings'
import type { CatalogData } from './types'

/**
 * O que as rotas `/shop` e `/categoria/[slug]` têm em comum: ler os parâmetros
 * com o catálogo carregado, o endereço de "Tentar de novo", o robots de página
 * filtrada e o título da aba.
 */

/** Os parâmetros como o Next entrega em `searchParams`. */
export type SearchParams = Record<string, string | string[] | undefined>

/** Com filtro, ordem ou busca: fora do Google, mas os links seguem. */
export const NOINDEX = { index: false, follow: true }

/** Lê o endereço com as listas e faixas carregadas (`categoria` só vale na `/shop`). */
export function queryFor(
  loaded: { data: CatalogData; settings: { ranges: PriceRange[] } },
  search: SearchParams,
  allowCategory: boolean,
): CatalogQuery {
  return parseCatalogParams(search, {
    lists: loaded.data.lists,
    ranges: loaded.settings.ranges,
    allowCategory,
  })
}

/** O mesmo endereço, com os parâmetros como chegaram (para "Tentar de novo"). */
export function sameHref(path: string, search: SearchParams): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      qs.append(key, v)
    }
  }
  const s = qs.toString()
  return s ? `${path}?${s}` : path
}

/**
 * Título da aba (WCAG 2.4.2): "Velas | Loja 7 Toco", "Velas – página 2 | Loja
 * 7 Toco", "Busca: vela | Loja 7 Toco". Só a `/shop` passa `q` (a página da
 * categoria não busca).
 */
export function pageTitle(name: string, pagina: number, q?: string | null): string {
  const base = q ? `Busca: ${q}` : name
  const page = pagina > 1 ? ` – página ${pagina}` : ''
  return `${base}${page} | ${brand.name}`
}
