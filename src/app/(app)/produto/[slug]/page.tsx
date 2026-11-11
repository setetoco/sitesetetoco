import configPromise from '@payload-config'
import { convertLexicalToPlaintext } from '@payloadcms/richtext-lexical/plaintext'
import type { Metadata } from 'next'
import { getCldImageUrl } from 'next-cloudinary'
import { notFound, permanentRedirect } from 'next/navigation'
import { getPayload } from 'payload'
import { cache } from 'react'

import { Breadcrumb, type Crumb } from '@/components/catalog/Breadcrumb'
import { ProductStory } from '@/components/product/ProductStory'
import { ProductView } from '@/components/product/ProductView.client'
import { brand } from '@/lib/brand'
import { NOINDEX } from '@/lib/catalog/route'
import { BRL } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import { getProductPage, loadProductPage } from '@/lib/product/load'
import { isAdminPreview } from '@/lib/preview/isAdminPreview'
import {
  defaultVariant,
  isBuyable,
  LEGACY_VARIANT_PARAM,
  VARIANT_PARAM,
  variantFromLegacyId,
  variantFromParam,
  variantValue,
} from '@/lib/product/selection'
import { hasStock } from '@/lib/product/stock'
import type { ProductPageData } from '@/lib/product/types'
import { getServerSideURL } from '@/utilities/getURL'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'

type SearchParams = Record<string, string | string[] | undefined>

type Args = {
  params: Promise<{ slug: string }>
  searchParams: Promise<SearchParams>
}

/** Tamanho da imagem de compartilhamento (Open Graph) feita da 1ª foto. */
const OG_IMAGE = { width: 1200, height: 630 }
/** Até onde vai a descrição do Google feita do texto do produto. */
const DESCRIPTION_MAX = 160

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

/** Texto corrido da descrição, sem quebras. */
const descriptionText = (data: ProductPageData): string =>
  data.description
    ? convertLexicalToPlaintext({ data: data.description }).replace(/\s+/g, ' ').trim()
    : ''

/** Começo do texto, até `DESCRIPTION_MAX` caracteres, cortado entre palavras (com "…"). */
function excerpt(text: string): string {
  if (text.length <= DESCRIPTION_MAX) return text
  const cut = text.slice(0, DESCRIPTION_MAX - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/** Imagem de compartilhamento: a do SEO do painel ou a 1ª foto (inteira, sem corte, como na página). */
function ogImage(data: ProductPageData) {
  if (data.meta.image) return data.meta.image
  const first = data.gallery[0]?.image
  if (!first || first.publicId === undefined) return null
  const url = getCldImageUrl(
    {
      src: first.publicId,
      rawTransformations: [`b_auto,c_pad,w_${OG_IMAGE.width},h_${OG_IMAGE.height}`],
      format: 'jpg',
    },
    {
      cloud: { cloudName: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME },
      url: { analytics: false },
    },
  )
  return { url, ...OG_IMAGE, alt: first.alt || data.title }
}

/** Em estoque: a variação que a página abre (a mais barata comprável) ou, sem variação, o produto. */
const inStock = (data: ProductPageData): boolean => {
  if (!data.hasVariants) return hasStock(data.inventory)
  const variant = defaultVariant(data)
  return variant !== null && isBuyable(variant)
}

/** Dados estruturados do produto para o Google: preço "a partir de" em reais ("24.90"). */
function productJsonLd(data: ProductPageData) {
  const url = new URL(productHref(data.slug), getServerSideURL()).toString()
  const description = descriptionText(data)
  const image = ogImage(data)?.url
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: data.title,
    ...(description ? { description } : {}),
    ...(image ? { image } : {}),
    ...(data.sku ? { sku: data.sku } : {}),
    url,
    offers: {
      '@type': 'Offer',
      price: (data.cents / 10 ** BRL.decimals).toFixed(BRL.decimals),
      priceCurrency: BRL.code,
      availability: inStock(data) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url,
    },
  }
}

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
            href: `/categoria/${encodeURIComponent(data.category.slug)}`,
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
  if (!data) notFound()

  const title = data.meta.title ?? `${data.title} | ${brand.name}`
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
