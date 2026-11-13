import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidateStoreTag } from '@/lib/cacheTags'

/**
 * A página de produto (cache `catalog`) mostra rótulo e valor das opções e o
 * rótulo dos tipos de variação, e acha a variação pelo `?variacao=` (slug do
 * valor): mudar ou apagar uma opção ou um tipo a atualiza. Não têm rascunho:
 * qualquer gravação revalida, como em `src/collections/Categories.ts`.
 */
export const revalidateCatalogOnChange: CollectionAfterChangeHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateStoreTag('catalog')
  return doc
}

export const revalidateCatalogOnDelete: CollectionAfterDeleteHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateStoreTag('catalog')
  return doc
}
