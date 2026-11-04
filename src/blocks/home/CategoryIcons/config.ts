import type { Block } from 'payload'

/** Fileira de ícones das categorias (`.cats` de home.html). As categorias vêm do catálogo, na ordem do cadastro. */
export const CategoryIcons: Block = {
  slug: 'categoryIcons',
  interfaceName: 'CategoryIconsBlock',
  labels: { singular: 'Fileira de categorias', plural: 'Fileiras de categorias' },
  fields: [
    { name: 'title', type: 'text', label: 'Título', defaultValue: 'Categorias populares' },
    {
      name: 'viewAllLabel',
      type: 'text',
      label: 'Texto do link para a loja',
      defaultValue: 'Ver todas',
    },
  ],
}
