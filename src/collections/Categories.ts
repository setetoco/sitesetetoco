import { slugPt } from '@/fields/slug'
import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'

export const Categories: CollectionConfig = {
  slug: 'categories',
  access: {
    create: adminOnly,
    delete: adminOnly,
    read: () => true,
    update: adminOnly,
  },
  admin: {
    useAsTitle: 'title',
    group: 'Catálogo',
  },
  labels: { singular: 'Categoria', plural: 'Categorias' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Nome',
      required: true,
    },
    slugPt({
      position: undefined,
    }),
  ],
}
