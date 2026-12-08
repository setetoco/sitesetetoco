import type { CollectionConfig, Field } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { revalidateTags } from '@/lib/cacheTags'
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
const revalidateCatalog = revalidateTags('catalog')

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
    afterDelete: [revalidateCatalog, reindexProductsOnDelete(slug)],
  },
  fields: [
    { name: 'title', type: 'text', label: 'Nome', required: true, unique: true },
    // Fora do `required` do Payload: o tipo gerado deixa o slug opcional na API local (o hook
    // do `slugPt` o gera do nome) e a coluna aceita nulo; o `validate` exige o slug ao salvar.
    slugPt({ position: undefined, required: false }),
    ...extraFields,
  ],
})
