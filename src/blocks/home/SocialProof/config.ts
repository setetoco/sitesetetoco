import type { Block } from 'payload'

import { EXAMPLE_ONLY_DESCRIPTION } from '@/fields/isExample'

/** "Quem compra, recomenda" (`.social` de home.html): números da loja e depoimentos do protótipo. */
export const SocialProof: Block = {
  slug: 'socialProof',
  interfaceName: 'SocialProofBlock',
  labels: { singular: 'Prova social (exemplo)', plural: 'Blocos de prova social (exemplo)' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      admin: { description: `${EXAMPLE_ONLY_DESCRIPTION} O título só é lido pelo leitor de tela.` },
    },
    {
      name: 'stats',
      type: 'array',
      label: 'Números',
      labels: { singular: 'Número', plural: 'Números' },
      maxRows: 4,
      fields: [
        { name: 'value', type: 'text', label: 'Valor', required: true },
        { name: 'label', type: 'text', label: 'Legenda', required: true },
      ],
    },
    {
      name: 'testimonials',
      type: 'array',
      label: 'Depoimentos',
      labels: { singular: 'Depoimento', plural: 'Depoimentos' },
      maxRows: 3,
      fields: [
        {
          name: 'quote',
          type: 'textarea',
          label: 'Depoimento',
          required: true,
          admin: { description: 'Sem aspas: elas aparecem sozinhas.' },
        },
        { name: 'name', type: 'text', label: 'Nome', required: true },
        { name: 'place', type: 'text', label: 'Cidade · UF' },
      ],
    },
  ],
}
