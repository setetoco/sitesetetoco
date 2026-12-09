import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath } from 'next/cache'

import { revalidateStoreTag } from '@/lib/cacheTags'
import type { Page } from '@/payload-types'

/** O endereço da página na loja: a de slug `home` é a home (`/`). */
const pathOf = (slug: string | null | undefined) => (slug === 'home' ? '/' : `/${slug}`)

/**
 * Página publicada, alterada ou despublicada: o Next refaz o endereço dela e, se ela estava
 * publicada em outro endereço (despublicou ou trocou de slug), o antigo também, e o menu e o
 * rodapé guardados.
 */
export const revalidatePage: CollectionAfterChangeHook<Page> = ({
  doc,
  previousDoc,
  req: { payload, context },
}) => {
  if (context.disableRevalidate) return doc
  const path = doc._status === 'published' ? pathOf(doc.slug) : null
  const oldPath = previousDoc?._status === 'published' ? pathOf(previousDoc.slug) : null
  for (const target of new Set([path, oldPath])) {
    if (!target) continue
    payload.logger.info({ msg: 'Página: revalidando o endereço', path: target })
    revalidatePath(target)
  }
  // Publicou, despublicou ou trocou de slug: o menu e o rodapé guardados citam a página
  // pelo slug publicado (`getCachedGlobal` lê como o visitante).
  if (path !== oldPath) revalidateMenus()
  return doc
}

function revalidateMenus(): void {
  revalidateStoreTag('global_header')
  revalidateStoreTag('global_footer')
}

/** Página apagada: o Next refaz o endereço dela, e o menu e o rodapé se ela estava publicada. */
export const revalidateDelete: CollectionAfterDeleteHook<Page> = ({ doc, req: { context } }) => {
  if (context.disableRevalidate) return doc
  revalidatePath(pathOf(doc?.slug))
  if (doc?._status === 'published') revalidateMenus()
  return doc
}
