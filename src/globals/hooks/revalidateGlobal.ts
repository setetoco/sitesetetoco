import type { GlobalAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

/** Limpa a tag que `getCachedGlobal` usa para o global (`global_<slug>`). */
export const revalidateGlobal =
  (tag: string): GlobalAfterChangeHook =>
  ({ doc, req: { context } }) => {
    if (!context.disableRevalidate) revalidateTag(tag, 'max')
    return doc
  }
