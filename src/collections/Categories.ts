import { slugPt } from '@/fields/slug'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
} from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { revalidateStoreTag } from '@/lib/cacheTags'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import {
  reindexProductsOnDelete,
  reindexProductsOnRename,
  rememberLinkedProducts,
} from '@/plugins/search'
import type { Category } from '@/payload-types'

/** Nome do desenho, para o dono escolher no painel. */
const ICON_LABELS: Record<(typeof CATEGORY_ICONS)[keyof typeof CATEGORY_ICONS], string> = {
  goblet: 'Taça',
  pendant: 'Pingente',
  droplet: 'Gota',
  gem: 'Pedra',
  leaf: 'Folha',
  key: 'Chave',
  candle: 'Vela',
  beads: 'Contas',
}

/** Revalida as categorias cacheadas: `catalog` (filtros) e `categories` (menu, home, rodapé). */
function revalidateCategoryTags() {
  revalidateStoreTag('catalog')
  revalidateStoreTag('categories')
}

/** Menu, fileira da home e rodapé leem as categorias de `getCategories`; o catálogo, de `getCatalog`. */
const revalidateCategories: CollectionAfterChangeHook<Category> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateCategoryTags()
  return doc
}

const revalidateDeletedCategory: CollectionAfterDeleteHook<Category> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) revalidateCategoryTags()
  return doc
}

export const Categories: CollectionConfig = {
  slug: 'categories',
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: publicAccess,
    update: isAdmin,
  },
  admin: {
    useAsTitle: 'title',
    group: 'Catálogo',
  },
  labels: { singular: 'Categoria', plural: 'Categorias' },
  hooks: {
    // renomear ou apagar refaz o texto da busca dos produtos ligados (src/plugins/search.ts)
    afterChange: [revalidateCategories, reindexProductsOnRename('categories')],
    beforeDelete: [rememberLinkedProducts('categories')],
    afterDelete: [revalidateDeletedCategory, reindexProductsOnDelete('categories')],
  },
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
    {
      name: 'description',
      type: 'textarea',
      label: 'Descrição',
      maxLength: 160,
      admin: {
        description: 'Aparece embaixo do título da categoria e no Google. Até 160 caracteres.',
      },
    },
    {
      name: 'icon',
      type: 'select',
      label: 'Ícone',
      admin: { description: 'Sem ícone, aparece o heptagrama da marca.' },
      options: Object.entries(CATEGORY_ICONS).map(([category, value]) => ({
        label: `${ICON_LABELS[value]} (${category})`,
        value,
      })),
    },
  ],
}
