import { revalidatePath } from 'next/cache'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidateStoreTag } from '@/lib/cacheTags'

/**
 * Revalida a vitrine da home (cache `home-showcase`), a própria home e o catálogo (tag
 * `catalog`), na hora (`revalidateStoreTag`).
 */
export function revalidateShowcase(): void {
  revalidateStoreTag('home-showcase')
  revalidateStoreTag('catalog')
  revalidatePath('/')
}

const published = (doc: { _status?: string | null } | undefined) => doc?._status === 'published'

/**
 * A vitrine da home e o catálogo mostram nome, preço, foto e estoque do produto publicado e
 * das variações publicadas: publicar, mudar, despublicar ou apagar um deles a
 * atualiza. Rascunho não muda a loja: nem o novo (a tela "criar" do painel o
 * grava durante a renderização, onde revalidar lança erro; padrão de
 * `revalidatePage`), nem o salvo por cima do publicado (autosave: `?draft=true`,
 * o publicado segue no ar e o Payload o manda como `previousDoc`).
 */
export const revalidateShowcaseOnChange: CollectionAfterChangeHook = ({
  doc,
  previousDoc,
  req: { context, query },
}) => {
  const draftSave = String(query?.draft) === 'true'
  const unpublished = published(previousDoc) && !published(doc) && !draftSave
  if (!context.disableRevalidate && (published(doc) || unpublished)) revalidateShowcase()
  return doc
}

export const revalidateShowcaseOnDelete: CollectionAfterDeleteHook = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate && published(doc)) revalidateShowcase()
  return doc
}
