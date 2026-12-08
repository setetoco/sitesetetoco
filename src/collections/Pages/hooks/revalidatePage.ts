import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath } from 'next/cache'

import type { Page } from '@/payload-types'

/** O endereço da página na loja: a de slug `home` é a home (`/`). */
const pathOf = (slug: string | null | undefined) => (slug === 'home' ? '/' : `/${slug}`)

/**
 * Página publicada, alterada ou despublicada: o Next refaz o endereço dela e, se ela estava
 * publicada em outro endereço (despublicou ou trocou de slug), o antigo também.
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
  return doc
}

/** Página apagada: o Next refaz o endereço dela. */
export const revalidateDelete: CollectionAfterDeleteHook<Page> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidatePath(pathOf(doc?.slug))
  return doc
}
