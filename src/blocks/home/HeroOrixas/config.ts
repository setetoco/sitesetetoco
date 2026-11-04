import type { Block } from 'payload'

import { link } from '@/fields/link'

/**
 * Hero da home (`.hero` de home.html): texto fixo à esquerda e, à direita, o
 * carrossel dos Orixás. Cada slide aponta para um Orixá do catálogo (nome e
 * Trono vêm de lá) e tem a própria foto opcional.
 */
export const HeroOrixas: Block = {
  slug: 'heroOrixas',
  interfaceName: 'HeroOrixasBlock',
  labels: { singular: 'Destaque com Orixás', plural: 'Destaques com Orixás' },
  fields: [
    { name: 'kicker', type: 'text', label: 'Linha acima do título' },
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      admin: { description: 'Título principal da página (o único de primeiro nível).' },
    },
    { name: 'text', type: 'textarea', label: 'Texto' },
    link({
      appearances: false,
      disableLabel: true,
      overrides: {
        name: 'primaryLink',
        label: 'Botão principal',
        admin: {
          description:
            'Aparece só quando a página tem o bloco de produtos. O texto acompanha o bloco: "Ver mais vendidos" ou "Ver destaques".',
        },
      },
    }),
    link({
      appearances: false,
      overrides: { name: 'secondaryLink', label: 'Link secundário' },
    }),
    {
      name: 'slides',
      type: 'array',
      label: 'Orixás do carrossel',
      labels: { singular: 'Orixá do carrossel', plural: 'Orixás do carrossel' },
      fields: [
        {
          name: 'orixa',
          type: 'relationship',
          relationTo: 'orixas',
          label: 'Orixá',
          required: true,
          admin: { description: 'O nome e o Trono vêm do cadastro do Orixá.' },
        },
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          label: 'Foto',
          admin: {
            description: 'Sem foto, aparece o desenho provisório (heptagrama, nome e Trono).',
          },
        },
      ],
    },
  ],
}
