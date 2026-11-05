import { slugPt } from '@/fields/slug'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeDeleteHook,
  CollectionConfig,
} from 'payload'

import { revalidateTag } from 'next/cache'

import { adminOnly } from '@/access/adminOnly'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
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

/** Menu, fileira da home e rodapé leem as categorias de `getCategories` (tag `categories`). */
const revalidateCategories: CollectionAfterChangeHook<Category> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag('categories', 'max')
  return doc
}

const revalidateDeletedCategory: CollectionAfterDeleteHook<Category> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) revalidateTag('categories', 'max')
  return doc
}

/**
 * Os submenus do cabeçalho (`header.megaMenus`) apontam para a categoria, e no
 * painel a categoria do submenu é obrigatória: o banco não aceita apagar a
 * categoria com um submenu ainda nela. Os submenus dela saem antes, na mesma
 * transação (`req`). Quem apaga direto no banco (`payload.db`) não passa aqui.
 */
const removeHeaderSubmenus: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const header = await req.payload.findGlobal({ slug: 'header', depth: 0, req })
  const menus = header.megaMenus ?? []
  const kept = menus.filter(
    ({ category }) => String(typeof category === 'object' ? category.id : category) !== String(id),
  )
  if (kept.length === menus.length) return
  await req.payload.updateGlobal({ slug: 'header', data: { megaMenus: kept }, req })
}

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
  hooks: {
    afterChange: [revalidateCategories],
    beforeDelete: [removeHeaderSubmenus],
    afterDelete: [revalidateDeletedCategory],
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
