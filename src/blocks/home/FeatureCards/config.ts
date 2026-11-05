import type { Block } from 'payload'

import { isExampleField } from '@/fields/isExample'

/** Cartões de destaque abaixo do hero (`.hero-products` de home.html): até 3, cada um ligado a um produto. */
export const FeatureCards: Block = {
  slug: 'featureCards',
  interfaceName: 'FeatureCardsBlock',
  labels: { singular: 'Cartões de destaque', plural: 'Grupos de cartões de destaque' },
  fields: [
    {
      name: 'cards',
      type: 'array',
      label: 'Cartões',
      labels: { singular: 'Cartão', plural: 'Cartões' },
      maxRows: 3,
      fields: [
        { name: 'kicker', type: 'text', label: 'Linha acima do título' },
        { name: 'title', type: 'text', label: 'Título', required: true },
        {
          name: 'product',
          type: 'relationship',
          relationTo: 'products',
          label: 'Produto',
          admin: { description: 'O link e o preço "a partir de" vêm do produto.' },
        },
        {
          name: 'priceFromCents',
          type: 'number',
          label: 'Preço "a partir de" (em centavos)',
          min: 0,
          admin: {
            description:
              'Só para cartão sem produto (conteúdo de exemplo); com produto, vale o preço dele. Em centavos: 18990 = R$ 189,90.',
          },
        },
        { name: 'linkLabel', type: 'text', label: 'Texto do link' },
        isExampleField(),
      ],
    },
  ],
}
