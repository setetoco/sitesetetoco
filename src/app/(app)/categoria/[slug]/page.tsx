import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { CatalogLoadError, CatalogPage } from '@/components/catalog/CatalogPage'
import { brand } from '@/lib/brand'
import { getCatalogSettings } from '@/lib/catalog/getCatalogSettings'
import { getCategoryDescription } from '@/lib/catalog/getCategoryDescription'
import { getCatalog } from '@/lib/catalog/load'
import { isFiltered } from '@/lib/catalog/params'
import { NOINDEX, pageTitle, queryFor, sameHref, type SearchParams } from '@/lib/catalog/pageSetup'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { categoryHref } from '@/lib/catalog/href'

import { NOT_FOUND_TITLE } from '../../siteMetadata'

type Args = {
  params: Promise<{ slug: string }>
  searchParams: Promise<SearchParams>
}

/**
 * Catálogo, configurações e frase da categoria; lança se a leitura falhar.
 * Slug que não é categoria cadastrada → 404. Uma leitura por requisição
 * (`cache`): metadados e página dividem o mesmo resultado, e a chave é só o
 * slug (os parâmetros da busca chegam em objetos diferentes).
 */
const loadCategory = cache(async (slug: string) => {
  const [data, settings] = await Promise.all([getCatalog(), getCatalogSettings()])
  const category = data.lists.categoria.find((c) => c.slug === slug)
  // Só de categoria cadastrada: slug inventado não cria entrada no cache.
  const description = category ? await getCategoryDescription(slug) : null
  // Só espaço conta como vazio: sem parágrafo e com a descrição padrão no Google.
  return { data, settings, category, description: description?.trim() || undefined }
})

type Loaded = Awaited<ReturnType<typeof loadCategory>>

export default async function CategoryPage({ params, searchParams }: Args) {
  const [{ slug }, search] = await Promise.all([params, searchParams])
  const path = categoryHref(slug)

  let loaded: Loaded
  try {
    loaded = await loadCategory(slug)
  } catch (error) {
    console.error(`[catalog] não foi possível ler o catálogo de ${path}`, safeErrorFields(error))
    return <CatalogLoadError retryHref={sameHref(path, search)} />
  }
  const { data, settings, category, description } = loaded
  if (!category) notFound()
  const query = queryFor(loaded, search, false)

  return (
    <CatalogPage
      title={category.title}
      description={description}
      path={path}
      data={data}
      settings={settings}
      query={query}
      base={{ categoria: slug }}
      // Exemplos do protótipo: decidido aqui, no servidor (docs/04-frontend/marca.md, Identidade 9).
      isProduction={process.env.NODE_ENV === 'production'}
      breadcrumb={[
        { name: 'Início', href: '/' },
        { name: category.title, href: path },
      ]}
    />
  )
}

export async function generateMetadata({ params, searchParams }: Args): Promise<Metadata> {
  const [{ slug }, search] = await Promise.all([params, searchParams])
  const path = categoryHref(slug)

  let loaded: Loaded
  try {
    loaded = await loadCategory(slug)
  } catch {
    // A página mostra o erro e deixa o rastro no log; aqui só não indexa.
    return { robots: NOINDEX }
  }
  const { category, description } = loaded
  // A página chama o notFound(); aqui só o título da aba do 404.
  if (!category) return { title: NOT_FOUND_TITLE }
  const query = queryFor(loaded, search, false)

  const title = pageTitle(category.title, query.pagina)
  const pageDescription =
    description ?? `${category.title} na ${brand.name}, com envio para todo o Brasil.`
  // A categoria sem filtro nem ordem; página 2+ aponta para si mesma.
  const canonical = query.pagina > 1 ? `${path}?pagina=${query.pagina}` : path
  return {
    title: { absolute: title },
    description: pageDescription,
    alternates: { canonical },
    openGraph: mergeOpenGraph({ title, description: pageDescription, url: canonical }),
    ...(isFiltered(query) ? { robots: NOINDEX } : {}),
  }
}
