import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
} from 'payload'

import { revalidatePath } from 'next/cache'

import { catalogList } from '@/collections/catalogList'
import { revalidateTags } from '@/lib/cacheTags'
import type { Orixa } from '@/payload-types'

/** O carrossel do hero mostra nome e Trono do Orixá: renomear no painel atualiza a home. */
const revalidateHome: CollectionAfterChangeHook<Orixa> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidatePath('/')
  return doc
}

const revalidateHomeOnDelete: CollectionAfterDeleteHook<Orixa> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidatePath('/')
  return doc
}

/** O card da vitrine da home mostra o nome do Orixá ("GUIAS · OXALÁ"; tag `home-showcase`). */
const revalidateShowcase = revalidateTags('home-showcase')

const list = catalogList({
  slug: 'orixas',
  singular: 'Orixá',
  plural: 'Orixás',
  extraFields: [
    { name: 'sense', type: 'text', label: 'Sentido' },
    {
      name: 'throne',
      type: 'text',
      label: 'Trono',
      admin: {
        description: 'Como aparece no carrossel da página inicial. Ex.: "Trono do Conhecimento".',
      },
    },
  ],
})

export const Orixas: CollectionConfig = {
  ...list,
  // os do catálogo (catalogList, inclusive o beforeDelete) e os da home
  hooks: {
    ...list.hooks,
    afterChange: [...(list.hooks?.afterChange ?? []), revalidateShowcase, revalidateHome],
    afterDelete: [...(list.hooks?.afterDelete ?? []), revalidateShowcase, revalidateHomeOnDelete],
  },
}
