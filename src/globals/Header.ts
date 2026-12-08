import type { Field, GlobalConfig, RelationshipFieldSingleValidation } from 'payload'
import { relationship } from 'payload/shared'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { isExampleField } from '@/fields/isExample'
import { link } from '@/fields/link'

import { revalidateGlobal } from './hooks/revalidateGlobal'

/**
 * A categoria do submenu é pedida ao salvar, mas sem `required`: assim a
 * coluna aceita null e apagar a categoria só limpa a referência (ON DELETE
 * SET NULL), em vez de falhar. Submenu sem categoria não aparece no site.
 */
const requiredCategory: RelationshipFieldSingleValidation = (value, options) =>
  value === null || value === undefined
    ? 'Escolha a categoria deste menu.'
    : relationship(value, options)

/** Colunas de um menu grande: título e lista de links. */
const columns = (): Field => ({
  name: 'columns',
  type: 'array',
  label: 'Colunas',
  labels: { singular: 'Coluna', plural: 'Colunas' },
  maxRows: 2,
  fields: [
    { name: 'title', type: 'text', label: 'Título', required: true },
    {
      name: 'links',
      type: 'array',
      label: 'Links',
      labels: { singular: 'Link', plural: 'Links' },
      fields: [link({ appearances: false })],
    },
  ],
})

/** Destaque ao lado das colunas. O link só aparece (e só é exigido) depois do texto. */
const feature = (): Field => ({
  name: 'feature',
  type: 'group',
  label: 'Destaque',
  fields: [
    {
      name: 'kicker',
      type: 'text',
      label: 'Chamada',
      admin: { placeholder: 'Destaque da semana' },
    },
    { name: 'text', type: 'text', label: 'Texto' },
    link({
      appearances: false,
      overrides: {
        admin: {
          condition: (_: unknown, siblingData: { text?: string }) => Boolean(siblingData?.text),
        },
      },
    }),
  ],
})

export const Header: GlobalConfig = {
  slug: 'header',
  label: 'Cabeçalho',
  access: {
    read: publicAccess,
    update: isAdmin,
  },
  hooks: {
    afterChange: [revalidateGlobal('global_header')],
  },
  fields: [
    {
      name: 'announcements',
      type: 'array',
      label: 'Barra de avisos',
      labels: { singular: 'Aviso', plural: 'Avisos' },
      maxRows: 5,
      fields: [
        { name: 'text', type: 'text', label: 'Texto', required: true },
        {
          name: 'highlight',
          type: 'text',
          label: 'Trecho em destaque',
          admin: { description: 'Parte do texto que aparece em negrito. Ex.: R$ 199' },
        },
        isExampleField(),
      ],
    },
    {
      name: 'megaMenus',
      type: 'array',
      label: 'Menus das categorias',
      labels: { singular: 'Menu', plural: 'Menus' },
      fields: [
        {
          name: 'category',
          type: 'relationship',
          label: 'Categoria',
          relationTo: 'categories',
          validate: requiredCategory,
        },
        columns(),
        feature(),
        isExampleField(),
      ],
    },
    {
      name: 'institutional',
      type: 'group',
      label: 'Menu Institucional',
      fields: [
        { name: 'label', type: 'text', label: 'Nome no menu', defaultValue: 'Institucional' },
        columns(),
        feature(),
        isExampleField(),
      ],
    },
    {
      name: 'extras',
      type: 'group',
      label: 'Itens extras',
      fields: [
        {
          name: 'showFavorites',
          type: 'checkbox',
          label: 'Mostrar Favoritos',
          defaultValue: false,
        },
        { name: 'exampleWhatsapp', type: 'text', label: 'WhatsApp de exemplo' },
        isExampleField(),
      ],
    },
    {
      name: 'searchSuggestions',
      type: 'group',
      label: 'Sugestões da busca',
      fields: [
        {
          name: 'recent',
          type: 'array',
          label: 'Buscas recentes',
          labels: { singular: 'Busca', plural: 'Buscas' },
          fields: [{ name: 'term', type: 'text', label: 'Termo', required: true }],
        },
        {
          name: 'popular',
          type: 'array',
          label: 'Mais buscados',
          labels: { singular: 'Busca', plural: 'Buscas' },
          fields: [{ name: 'term', type: 'text', label: 'Termo', required: true }],
        },
        isExampleField(),
      ],
    },
  ],
}
