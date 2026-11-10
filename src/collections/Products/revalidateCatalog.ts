import { revalidateTag } from 'next/cache'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

/**
 * A página de produto (cache `catalog`) mostra rótulo e valor das opções e o
 * rótulo dos tipos de variação, e acha a variação pelo `?variacao=` (slug do
 * valor): mudar ou apagar uma opção ou um tipo a atualiza. Não têm rascunho:
 * qualquer gravação revalida, como em `src/collections/Categories.ts`.
 */
export const revalidateCatalogOnChange: CollectionAfterChangeHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag('catalog', 'max')
  return doc
}

export const revalidateCatalogOnDelete: CollectionAfterDeleteHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag('catalog', 'max')
  return doc
}
