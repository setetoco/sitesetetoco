import configPromise from '@payload-config'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { permanentRedirect } from 'next/navigation'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { CatalogLoadError, CatalogPage } from '@/components/catalog/CatalogPage'
import { brand } from '@/lib/brand'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import { getCategorySlug } from '@/lib/catalog/getCategorySlug'
import { getCatalog } from '@/lib/catalog/load'
import { catalogHref, isFiltered } from '@/lib/catalog/params'
import { NOINDEX, pageTitle, queryFor, sameHref, type SearchParams } from '@/lib/catalog/pageSetup'
import { suggestTerm } from '@/lib/search/query'
import { searchRelevance } from '@/lib/search/relevance'
import { restoreSpelling } from '@/lib/search/spelling'
import { isSearch, searchTerms } from '@/lib/search/terms'
import { parseDbId } from '@/lib/dbId'
import { consumeLimit, NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { categoryHref } from '@/lib/catalog/href'

type Args = {
  searchParams: Promise<SearchParams>
}

const PATH = '/shop'
const TITLE = 'Todos os produtos'

/**
 * Catálogo e configurações; lança se a leitura falhar. Uma leitura por
 * requisição (`cache`): metadados e página dividem o mesmo resultado.
 */
const loadShop = cache(async () => {
  const [data, settings] = await Promise.all([getCatalog(), getCatalogSettings()])
  return { data, settings }
})

/** Os nomes de onde o índice tira as palavras: produtos, categorias, Orixás, finalidades e materiais. */
const catalogNames = ({ items, lists }: Loaded['data']) => [
  ...items.map(({ title }) => title),
  ...Object.values(lists).flatMap((list) => list.map(({ title }) => title)),
]

/**
 * A busca da página, uma vez por requisição e termo: termos → sinônimos do
 * global "Catálogo" → índice. Os achados (id → nota) vão como `relevance` para
 * a ordem; sem nenhum NO CATÁLOGO (o índice pode achar um id que o catálogo
 * exclui: sem preço vendável, cache velho), o "Você quis dizer": a palavra
 * parecida do índice é o link; a tela a mostra com a grafia dos nomes de
 * produtos e listas do catálogo ("micanga" → "miçanga"). O SKU fica de fora:
 * o catálogo não o traz.
 */
const loadSearch = cache(async (q: string) => {
  const terms = searchTerms(q)
  const [{ data, settings }, payload] = await Promise.all([
    loadShop(),
    getPayload({ config: configPromise }),
  ])
  const relevance = await searchRelevance(payload, terms, settings.synonyms)
  const found = data.items.some((item) => relevance.has(item.id))
  const suggested = found ? null : await suggestTerm(payload, terms)
  const suggestion = suggested
    ? { term: restoreSpelling(suggested, catalogNames(data)), q: suggested }
    : null
  return { relevance, suggestion }
})

type Loaded = Awaited<ReturnType<typeof loadShop>>
type Found = Awaited<ReturnType<typeof loadSearch>>

/**
 * Link antigo do exemplo (`/shop?category=<id>`): o destino é a categoria
 * pelo slug, com os outros parâmetros na ordem canônica e sem o `q` (a página
 * da categoria não busca); id que não é número (ou passa do int4) ou não
 * existe → a própria `/shop` sem ele (aí o `q` fica: lá a busca vale).
 */
async function legacyCategoryTarget(loaded: Loaded, search: SearchParams): Promise<string> {
  const { category, ...rest } = search
  const id = Array.isArray(category) ? category[0] : category
  const categoryId = parseDbId(id)
  const slug = categoryId ? await getCategorySlug(categoryId) : null
  if (!slug) return catalogHref(PATH, queryFor(loaded, rest, true))
  const path = categoryHref(slug)
  return catalogHref(path, queryFor(loaded, rest, false))
}

export default async function ShopPage({ searchParams }: Args) {
  const search = await searchParams

  let loaded: Loaded
  let legacy: string | undefined
  let found: Found | undefined
  let limited: string | null = null
  try {
    loaded = await loadShop()
    if (search.category !== undefined) legacy = await legacyCategoryTarget(loaded, search)
    const q = queryFor(loaded, search, true).q
    // só palavras vazias: não é busca, a página mostra todos os produtos
    if (isSearch(q) && !legacy) {
      // Limite por IP só na busca (até 2 consultas ao índice); a lista sai do cache (P-1702).
      const payload = await getPayload({ config: configPromise })
      const limit = await consumeLimit(payload, 'catalogSearch', await headers())
      if (limit.ok) found = await loadSearch(q)
      else limited = limit.noIp ? NO_CLIENT_IP : TOO_MANY_REQUESTS
    }
  } catch (error) {
    console.error(`[catalog] não foi possível ler o catálogo de ${PATH}`, safeErrorFields(error))
    return <CatalogLoadError retryHref={sameHref(PATH, search)} />
  }
  // Fora do `try`: o redirecionamento lança de propósito (308).
  if (legacy !== undefined) permanentRedirect(legacy)
  if (limited) {
    return <CatalogLoadError retryHref={sameHref(PATH, search)} message={limited} />
  }

  const { data, settings } = loaded
  const query = queryFor(loaded, search, true)

  return (
    <CatalogPage
      title={TITLE}
      path={PATH}
      data={data}
      settings={settings}
      query={query}
      search={query.q && found ? { q: query.q, ...found } : undefined}
      // Exemplos do protótipo: decidido aqui, no servidor (docs/04-frontend/marca.md, Identidade 9).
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
  const query = queryFor(loaded, search, true)

  const title = pageTitle(TITLE, query.pagina, isSearch(query.q) ? query.q : null)
  const description = `${TITLE} da ${brand.name}, com envio para todo o Brasil.`
  // A /shop sem filtro, ordem nem busca; página 2+ aponta para si mesma.
  const canonical = query.pagina > 1 ? `${PATH}?pagina=${query.pagina}` : PATH
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: mergeOpenGraph({ title, description, url: canonical }),
    ...(isFiltered(query) ? { robots: NOINDEX } : {}),
  }
}
