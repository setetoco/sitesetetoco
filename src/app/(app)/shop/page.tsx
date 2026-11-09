import type { Metadata } from 'next'
import { permanentRedirect } from 'next/navigation'
import React, { cache } from 'react'

import { CatalogLoadError, CatalogPage } from '@/components/catalog/CatalogPage'
import { brand } from '@/lib/brand'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import { getCategorySlug } from '@/lib/catalog/getCategorySlug'
import { getCatalog } from '@/lib/catalog/load'
import { catalogHref, isFiltered, parseCatalogParams } from '@/lib/catalog/params'
import { searchProducts } from '@/lib/catalog/search'

type SearchParams = Record<string, string | string[] | undefined>

type Args = {
  searchParams: Promise<SearchParams>
}

const PATH = '/shop'
const TITLE = 'Todos os produtos'

/** Com filtro, ordem ou busca: fora do Google, mas os links seguem. */
const NOINDEX = { index: false, follow: true }

/**
 * Catálogo e configurações; lança se a leitura falhar. Uma leitura por
 * requisição (`cache`): metadados e página dividem o mesmo resultado.
 */
const loadShop = cache(async () => {
  const [data, settings] = await Promise.all([getCatalog(), getCatalogSettings()])
  return { data, settings }
})

/** A busca da página, uma vez por requisição e termo. */
const loadSearch = cache((q: string) => searchProducts(q))

type Loaded = Awaited<ReturnType<typeof loadShop>>

function queryFor({ data, settings }: Loaded, search: SearchParams, allowCategory = true) {
  return parseCatalogParams(search, { lists: data.lists, ranges: settings.ranges, allowCategory })
}

/**
 * Link antigo do exemplo (`/shop?category=<id>`): o destino é a categoria
 * pelo slug, com os outros parâmetros na ordem canônica; id que não é número
 * ou não existe → a própria `/shop` sem ele.
 */
async function legacyCategoryTarget(loaded: Loaded, search: SearchParams): Promise<string> {
  const { category, ...rest } = search
  const id = Array.isArray(category) ? category[0] : category
  const slug = id && /^[1-9]\d{0,9}$/.test(id) ? await getCategorySlug(Number(id)) : null
  if (!slug) return catalogHref(PATH, queryFor(loaded, rest))
  const path = `/categoria/${encodeURIComponent(slug)}`
  return catalogHref(path, queryFor(loaded, rest, false))
}

/** O mesmo endereço, com os parâmetros como chegaram (para "Tentar de novo"). */
function sameHref(search: SearchParams): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      qs.append(key, v)
    }
  }
  const s = qs.toString()
  return s ? `${PATH}?${s}` : PATH
}

export default async function ShopPage({ searchParams }: Args) {
  const search = await searchParams

  let loaded: Loaded
  let legacy: string | undefined
  let relevance: Map<number, number> | undefined
  try {
    loaded = await loadShop()
    if (search.category !== undefined) legacy = await legacyCategoryTarget(loaded, search)
    const q = queryFor(loaded, search).q
    if (q && !legacy) relevance = await loadSearch(q)
  } catch (error) {
    console.error(`[catalog] não foi possível ler o catálogo de ${PATH}`, error)
    return <CatalogLoadError retryHref={sameHref(search)} />
  }
  // Fora do `try`: o redirecionamento lança de propósito (308).
  if (legacy !== undefined) permanentRedirect(legacy)

  const { data, settings } = loaded
  const query = queryFor(loaded, search)

  return (
    <CatalogPage
      title={TITLE}
      path={PATH}
      data={data}
      settings={settings}
      query={query}
      search={query.q && relevance ? { q: query.q, relevance } : undefined}
      // Exemplos do protótipo: decidido aqui, no servidor (docs/design.md, Identidade 9).
      isProduction={process.env.NODE_ENV === 'production'}
      breadcrumb={[
        { name: 'Início', href: '/' },
        { name: TITLE, href: PATH },
      ]}
    />
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const search = await searchParams

  let loaded: Loaded
  try {
    loaded = await loadShop()
  } catch {
    // A página mostra o erro e deixa o rastro no log; aqui só não indexa.
    return { robots: NOINDEX }
  }
  const query = queryFor(loaded, search)

  return {
    title: { absolute: `${TITLE} | ${brand.name}` },
    description: `${TITLE} da ${brand.name}, com envio para todo o Brasil.`,
    // A /shop sem filtro, ordem nem busca; página 2+ aponta para si mesma.
    alternates: { canonical: query.pagina > 1 ? `${PATH}?pagina=${query.pagina}` : PATH },
    ...(isFiltered(query) ? { robots: NOINDEX } : {}),
  }
}
