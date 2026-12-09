import type { Metadata } from 'next'

import { brand } from '@/lib/brand'

import type { Page } from '../payload-types'

import { getServerSideURL } from './getURL'
import { mergeOpenGraph } from './mergeOpenGraph'

/** Endereço de uma página do painel: a home é a raiz. */
const pagePath = (slug: string | null | undefined) => (!slug || slug === 'home' ? '/' : `/${slug}`)

/**
 * Metadados das páginas do painel (`/[slug]` e a home). O título do SEO já sai com a marca
 * (`generateTitle` do plugin): vai como `absolute`, senão o modelo do layout somaria outra.
 * Sem ele, o título da página, e o layout soma a marca.
 */
export const generateMeta = async ({ doc }: { doc: Page }): Promise<Metadata> => {
  const image = doc.meta?.image
  // A foto vem do Cloudinary com endereço completo; um caminho relativo ganha o da loja.
  const ogImage =
    typeof image === 'object' && image?.url ? new URL(image.url, getServerSideURL()).href : null
  const path = pagePath(doc.slug)
  const title = doc.meta?.title || doc.title || brand.name

  return {
    title: doc.meta?.title ? { absolute: doc.meta.title } : title,
    description: doc.meta?.description,
    alternates: { canonical: path },
    openGraph: mergeOpenGraph({
      title,
      url: path,
      ...(doc.meta?.description ? { description: doc.meta.description } : {}),
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    }),
  }
}
