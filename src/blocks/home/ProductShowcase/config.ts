import type { Block } from 'payload'

import { isExampleField } from '@/fields/isExample'

const centsDescription = 'Em centavos: 8990 = R$ 89,90.'

/**
 * Vitrine "Mais vendidos" (`.bs` de home.html): produtos reais escolhidos
 * sozinhos (sorteio do dia → mais vendidos). Os cartões de exemplo reproduzem
 * os do protótipo e só aparecem no desenvolvimento.
 */
export const ProductShowcase: Block = {
  slug: 'productShowcase',
  interfaceName: 'ProductShowcaseBlock',
  labels: { singular: 'Vitrine de produtos', plural: 'Vitrines de produtos' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      defaultValue: 'Mais vendidos',
      admin: {
        description:
          'Aparece quando há vendas suficientes. Até lá, a vitrine sorteia produtos com estoque a cada dia e o título é "Destaques".',
      },
    },
    { name: 'tabs', type: 'checkbox', label: 'Abas por categoria', defaultValue: true },
    {
      name: 'viewAllLabel',
      type: 'text',
      label: 'Texto do link para a loja',
      defaultValue: 'Ver todos',
    },
    {
      name: 'exampleCards',
      type: 'array',
      label: 'Cartões de exemplo',
      labels: { singular: 'Cartão de exemplo', plural: 'Cartões de exemplo' },
      maxRows: 8,
      admin: {
        description:
          'Só com "Conteúdo de exemplo" marcado, no ambiente de desenvolvimento. No site no ar, a vitrine mostra os produtos reais.',
      },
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
        { name: 'rating', type: 'number', label: 'Nota (0 a 5)', min: 0, max: 5 },
        { name: 'reviews', type: 'number', label: 'Número de avaliações', min: 0 },
        {
          name: 'badge',
          type: 'text',
          label: 'Selo',
          admin: { description: 'Ex.: "Mais vendido". Sem selo, o desconto aparece no lugar.' },
        },
        {
          name: 'stockNote',
          type: 'text',
          label: 'Aviso de estoque',
          admin: { description: 'Ex.: "Restam 4 unidades".' },
        },
      ],
    },
    isExampleField(),
  ],
}
