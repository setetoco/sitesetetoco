import configPromise from '@payload-config'
import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { getPayload } from 'payload'
import { cache } from 'react'

import { Breadcrumb, type Crumb } from '@/components/catalog/Breadcrumb'
import { ProductStory } from '@/components/product/ProductStory'
import { ProductView } from '@/components/product/ProductView.client'
import { brand } from '@/lib/brand'
import { categoryHref } from '@/lib/catalog/href'
import { NOINDEX } from '@/lib/catalog/pageSetup'
import { productHref } from '@/lib/product/href'
import { getProductPage, loadProductPage } from '@/lib/product/load'
import { isAdminPreview } from '@/lib/preview/isAdminPreview'
import { descriptionText, excerpt, ogImage, productJsonLd } from '@/lib/product/seo'
import {
  defaultVariant,
  LEGACY_VARIANT_PARAM,
  VARIANT_PARAM,
  variantFromLegacyId,
  variantFromParam,
  variantValue,
} from '@/lib/product/selection'
import type { ProductPageData } from '@/lib/product/types'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'

import { NOT_FOUND_TITLE } from '../../siteMetadata'

type SearchParams = Record<string, string | string[] | undefined>

type Args = {
  params: Promise<{ slug: string }>
  searchParams: Promise<SearchParams>
}

/**
 * O produto, lido uma vez por pedido (`cache`: metadados e página dividem o
 * resultado; a chave é só o slug). Público: do cache da tag `catalog`. Modo
 * rascunho (pré-visualização do painel, só para administrador logado): a última
 * versão, direto do banco. `null` = 404.
 */
const loadProduct = cache(async (slug: string): Promise<ProductPageData | null> => {
  if (!(await isAdminPreview())) return getProductPage(slug)
  return loadProductPage(await getPayload({ config: configPromise }), slug, { draft: true })
})

export default async function ProductPage({ params, searchParams }: Args) {
  const [{ slug }, search] = await Promise.all([params, searchParams])
  const data = await loadProduct(slug)
  if (!data) notFound()

  // Link antigo do exemplo (`?variant=<id>`): de vez para o endereço novo.
  const legacy = variantFromLegacyId(data, search[LEGACY_VARIANT_PARAM])
  if (legacy) permanentRedirect(productHref(data.slug, variantValue(data.groups, legacy)))

  const initial = variantFromParam(data, search[VARIANT_PARAM]) ?? defaultVariant(data)
  // Ao navegador vai só o que a compra mostra: textos longos e SEO ficam aqui.
  const { description: _description, usageCare: _usageCare, meta: _meta, ...view } = data
  const breadcrumb: Crumb[] = [
    { name: 'Início', href: '/' },
    ...(data.category
      ? [
          {
            name: data.category.title,
            href: categoryHref(data.category.slug),
          },
        ]
      : []),
    { name: data.title, href: productHref(data.slug) },
  ]

  return (
    <div className="mx-auto w-full max-w-loja px-5 pt-6 pb-14">
      {/* Rascunho sem preço vendável: sem oferta para o Google (a página já é noindex). */}
      {data.isDraft && data.cents === 0 ? null : (
        <script
          type="application/ld+json"
          // `<` escapado: um nome com "</script>" não fecha a tag.
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(productJsonLd(data)).replace(/</g, '\\u003c'),
          }}
        />
      )}
      <Breadcrumb items={breadcrumb} />
      <ProductView data={view} initialVariantId={initial?.id ?? null} />
      <ProductStory description={data.description} usageCare={data.usageCare} />
    </div>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug } = await params
  const data = await loadProduct(slug)
  // A página chama o notFound(); aqui só o título da aba do 404.
  if (!data) return { title: NOT_FOUND_TITLE }

  // O título do SEO vale inteiro; sem o nome da loja (o seed grava só o do produto), ganha
  // "| <loja>", como toda página da loja.
  const seoTitle = data.meta.title ?? data.title
  const title = seoTitle.includes(brand.name) ? seoTitle : `${seoTitle} | ${brand.name}`
  const description = data.meta.description ?? excerpt(descriptionText(data))
  // Uma página por produto: sem `?variacao`.
  const canonical = productHref(data.slug)
  const image = ogImage(data)

  return {
    title: { absolute: title },
    ...(description ? { description } : {}),
    alternates: { canonical },
    openGraph: mergeOpenGraph({
      title,
      ...(description ? { description } : {}),
      url: canonical,
      ...(image ? { images: [image] } : {}),
    }),
    ...(data.isDraft ? { robots: NOINDEX } : {}),
  }
}
