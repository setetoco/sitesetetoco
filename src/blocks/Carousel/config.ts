import type { Block } from 'payload'

export const Carousel: Block = {
  slug: 'carousel',
  fields: [
    {
      name: 'populateBy',
      type: 'select',
      label: 'Preencher por',
      defaultValue: 'collection',
      options: [
        {
          label: 'Coleção',
          value: 'collection',
        },
        {
          label: 'Seleção manual',
          value: 'selection',
        },
      ],
    },
    {
      name: 'relationTo',
      type: 'select',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'collection',
      },
      defaultValue: 'products',
      label: 'Coleção a mostrar',
      options: [
        {
          label: 'Produtos',
          value: 'products',
        },
      ],
    },
    {
      name: 'categories',
      type: 'relationship',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'collection',
      },
      hasMany: true,
      label: 'Categorias a mostrar',
      relationTo: 'categories',
    },
    {
      name: 'limit',
      type: 'number',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'collection',
        step: 1,
      },
      defaultValue: 10,
      label: 'Limite',
    },
    {
      name: 'selectedDocs',
      type: 'relationship',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'selection',
      },
      hasMany: true,
      label: 'Produtos selecionados',
      relationTo: ['products'],
    },
    {
      name: 'populatedDocs',
      type: 'relationship',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'collection',
        description: 'Preenchido automaticamente ao carregar a página.',
        disabled: true,
      },
      hasMany: true,
      label: 'Produtos carregados',
      relationTo: ['products'],
    },
    {
      name: 'populatedDocsTotal',
      type: 'number',
      admin: {
        condition: (_, siblingData) => siblingData.populateBy === 'collection',
        description: 'Preenchido automaticamente ao carregar a página.',
        disabled: true,
        step: 1,
      },
      label: 'Total de produtos carregados',
    },
  ],
  interfaceName: 'CarouselBlock',
  labels: {
    plural: 'Carrosséis',
    singular: 'Carrossel',
  },
}
