import { convertLexicalToPlaintext } from '@payloadcms/richtext-lexical/plaintext'
import { getCldImageUrl } from 'next-cloudinary' // eslint-disable-line no-restricted-imports -- só a URL da imagem de compartilhamento (OG), não uma foto na tela

import { BRL } from '@/lib/locale'
import { productHref } from '@/lib/product/href'
import { defaultVariant, isAvailable } from '@/lib/product/selection'
import type { ProductPageData } from '@/lib/product/types'
import { getServerSideURL } from '@/utilities/getURL'

// SEO da página de produto (`produto/[slug]/page.tsx`): descrição do Google, imagem de
// compartilhamento e dados estruturados.

/** Tamanho da imagem de compartilhamento (Open Graph) feita da 1ª foto. */
const OG_IMAGE = { width: 1200, height: 630 }
/** Até onde vai a descrição do Google feita do texto do produto. */
const DESCRIPTION_MAX = 160

/** Texto corrido da descrição, sem quebras. */
export const descriptionText = (data: ProductPageData): string =>
  data.description
    ? convertLexicalToPlaintext({ data: data.description }).replace(/\s+/g, ' ').trim()
    : ''

/** Começo do texto, até `DESCRIPTION_MAX` caracteres, cortado entre palavras (com "…"). */
export function excerpt(text: string): string {
  if (text.length <= DESCRIPTION_MAX) return text
  const cut = text.slice(0, DESCRIPTION_MAX - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/** Imagem de compartilhamento: a do SEO do painel ou a 1ª foto (inteira, sem corte, como na página). */
export function ogImage(data: ProductPageData) {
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

/** Dados estruturados do produto para o Google: preço "a partir de" em reais ("24.90"). */
export function productJsonLd(data: ProductPageData) {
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
      // Em estoque: a variação que a página abre sem `?variacao` (a mais barata comprável) ou, sem variação, o produto.
      availability: isAvailable(data, defaultVariant(data))
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      url,
    },
  }
}
