import type { Block } from 'payload'

import { EXAMPLE_ONLY_DESCRIPTION } from '@/fields/isExample'

const centsDescription = 'Em centavos: 3490 = R$ 34,90.'

/** "Ofertas da semana" (`.of` de home.html): cartões do protótipo com a barra de vendidos. */
export const WeeklyOffers: Block = {
  slug: 'weeklyOffers',
  interfaceName: 'WeeklyOffersBlock',
  labels: { singular: 'Ofertas da semana (exemplo)', plural: 'Blocos de ofertas (exemplo)' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      admin: {
        description: `${EXAMPLE_ONLY_DESCRIPTION} Da 2ª palavra em diante, o título fica em destaque.`,
      },
    },
    { name: 'viewAllLabel', type: 'text', label: 'Texto do link para a loja' },
    {
      name: 'cards',
      type: 'array',
      label: 'Cartões',
      labels: { singular: 'Cartão', plural: 'Cartões' },
      maxRows: 8,
      fields: [
        { name: 'name', type: 'text', label: 'Nome', required: true },
        { name: 'category', type: 'text', label: 'Categoria' },
        {
          name: 'cents',
          type: 'number',
          label: 'Preço (em centavos)',
          required: true,
          min: 0,
          admin: { description: centsDescription },
        },
        {
          name: 'oldCents',
          type: 'number',
          label: 'Preço antigo (em centavos)',
          min: 0,
          admin: { description: `Riscado ao lado do preço. ${centsDescription}` },
        },
        {
          name: 'discountLabel',
          type: 'text',
          label: 'Selo de desconto',
          admin: { description: 'Ex.: "-30%". Vazio: calculado pelos preços.' },
        },
        { name: 'rating', type: 'number', label: 'Nota (0 a 5)', min: 0, max: 5 },
        { name: 'reviews', type: 'number', label: 'Número de avaliações', min: 0 },
        { name: 'sold', type: 'number', label: 'Vendidos', min: 0 },
        {
          name: 'total',
          type: 'number',
          label: 'Total do lote',
          min: 0,
          admin: { description: 'Com vendidos e total, aparece a barra "32 de 40 vendidos".' },
        },
      ],
    },
  ],
}
