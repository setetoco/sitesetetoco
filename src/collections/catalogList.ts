import type { CollectionConfig, Field } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import { slugPt } from '@/fields/slug'

type CatalogListArgs = {
  slug: string
  singular: string
  plural: string
  extraFields?: Field[]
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
    create: adminOnly,
    delete: adminOnly,
    read: () => true,
    update: adminOnly,
  },
  admin: {
    defaultColumns: ['title', ...extraFields.flatMap((field) => ('name' in field ? [field.name] : []))],
    group: 'Catálogo',
    useAsTitle: 'title',
  },
  labels: { singular, plural },
  fields: [
    { name: 'title', type: 'text', label: 'Nome', required: true, unique: true },
    // Coluna aceita nulo (as listas já tinham linhas antes do slug: um NOT NULL novo pediria
    // para apagar dados no ajuste do banco); o `validate` do `slugPt` exige o slug ao salvar.
    slugPt({ position: undefined, required: false }),
    ...extraFields,
  ],
})
