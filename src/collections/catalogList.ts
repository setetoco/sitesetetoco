import type { CollectionConfig, Field } from 'payload'

import { adminOnly } from '@/access/adminOnly'

type CatalogListArgs = {
  slug: string
  singular: string
  plural: string
  extraFields?: Field[]
}

/** Admin-editable list (e.g. orixás, finalidades) that products link to. */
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
  fields: [{ name: 'title', type: 'text', label: 'Nome', required: true, unique: true }, ...extraFields],
})
