import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
  Field,
} from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { revalidateStoreTag } from '@/lib/cacheTags'
import { slugPt } from '@/fields/slug'
import {
  reindexProductsOnDelete,
  reindexProductsOnRename,
  rememberLinkedProducts,
} from '@/plugins/search'

type CatalogListArgs = {
  slug: 'orixas' | 'purposes' | 'materials'
  singular: string
  plural: string
  extraFields?: Field[]
}

/** Os filtros do catálogo (`getCatalog`, tag `catalog`) mostram nome e slug da lista. */
const revalidateCatalog: CollectionAfterChangeHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateStoreTag('catalog')
  return doc
}

const revalidateCatalogOnDelete: CollectionAfterDeleteHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateStoreTag('catalog')
  return doc
}

/** Admin-editable list (e.g. orixás, finalidades) that products link to; the slug goes in the filter URL. */
export const catalogList = ({
  slug,
  singular,
  plural,
  extraFields = [],
}: CatalogListArgs): CollectionConfig => ({
  slug,
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: publicAccess,
    update: isAdmin,
  },
  admin: {
    defaultColumns: [
      'title',
      ...extraFields.flatMap((field) => ('name' in field ? [field.name] : [])),
    ],
    group: 'Catálogo',
    useAsTitle: 'title',
  },
  labels: { singular, plural },
  // renomear ou apagar refaz o texto da busca dos produtos ligados (src/plugins/search.ts)
  hooks: {
    afterChange: [revalidateCatalog, reindexProductsOnRename(slug)],
    beforeDelete: [rememberLinkedProducts(slug)],
    afterDelete: [revalidateCatalogOnDelete, reindexProductsOnDelete(slug)],
  },
  fields: [
    { name: 'title', type: 'text', label: 'Nome', required: true, unique: true },
    // Coluna aceita nulo (as listas já tinham linhas antes do slug: um NOT NULL novo pediria
    // para apagar dados no ajuste do banco); o `validate` do `slugPt` exige o slug ao salvar.
    slugPt({ position: undefined, required: false }),
    ...extraFields,
  ],
})
