import type { PreviewSearchParams } from '@/app/(app)/next/preview/route'
import { productHref } from '@/lib/product/href'
import type { PayloadRequest } from 'payload'

type Props = {
  collection: 'pages' | 'products'
  slug: string
  req: PayloadRequest
}

/** Caminho da pré-visualização do painel: produto em `/produto/<slug>`, página em `/<slug>`. */
export const generatePreviewPath = ({ collection, slug }: Props) => {
  if (slug === undefined || slug === null) {
    return null
  }

  const path = collection === 'products' ? productHref(slug) : `/${encodeURIComponent(slug)}`

  const encodedParams = new URLSearchParams({
    path,
    previewSecret: process.env.PREVIEW_SECRET || '',
  } satisfies PreviewSearchParams)

  return `/next/preview?${encodedParams.toString()}`
}
