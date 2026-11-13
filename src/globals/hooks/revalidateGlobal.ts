import type { GlobalAfterChangeHook } from 'payload'

import { revalidateStoreTag, type StoreTag } from '@/lib/cacheTags'

/** Limpa a tag do cache que lê o global (`global_<slug>` do `getCachedGlobal`, `catalog`). */
export const revalidateGlobal =
  (tag: StoreTag): GlobalAfterChangeHook =>
  ({ doc, req: { context } }) => {
    if (!context.disableRevalidate) revalidateStoreTag(tag)
    return doc
  }
