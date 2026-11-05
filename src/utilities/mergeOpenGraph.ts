import type { Metadata } from 'next'

import { brand } from '@/lib/brand'

/** Compartilhamento com a marca da loja. Sem imagem até a da loja existir (etapa 18). */
const defaultOpenGraph: Metadata['openGraph'] = {
  type: 'website',
  locale: 'pt_BR',
  siteName: brand.name,
  title: brand.name,
  description: brand.positioning,
}

export const mergeOpenGraph = (og?: Partial<Metadata['openGraph']>): Metadata['openGraph'] => {
  const { images, ...rest } = og ?? {}
  return {
    ...defaultOpenGraph,
    ...rest,
    ...(images ? { images } : {}),
  }
}
