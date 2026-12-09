import { slugPt } from '@/fields/slug'
import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { revalidateTags } from '@/lib/cacheTags'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import {
  reindexProductsOnDelete,
  reindexProductsOnRename,
  rememberLinkedProducts,
} from '@/plugins/search'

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

/**
 * Filtros e cards do catálogo (`getCatalog`, tag `catalog`); menu, fileira da home e rodapé
 * (`getCategories`, tag `categories`); cards da vitrine da home, com o nome e o desenho da
 * categoria (`getShowcase`, tag `home-showcase`).
 */
const revalidateCategories = revalidateTags('catalog', 'categories', 'home-showcase')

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
    afterDelete: [revalidateCategories, reindexProductsOnDelete('categories')],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Nome',
      required: true,
      unique: true,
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
