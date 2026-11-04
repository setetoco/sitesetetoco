import type { Block } from 'payload'

import { EXAMPLE_ONLY_DESCRIPTION } from '@/fields/isExample'

/** "Saberes do axé" (`.blog` de home.html): chamadas de artigos do protótipo (o blog ainda não existe). */
export const BlogTeaser: Block = {
  slug: 'blogTeaser',
  interfaceName: 'BlogTeaserBlock',
  labels: { singular: 'Chamada do blog (exemplo)', plural: 'Chamadas do blog (exemplo)' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      admin: { description: EXAMPLE_ONLY_DESCRIPTION },
    },
    { name: 'subtitle', type: 'text', label: 'Subtítulo' },
    { name: 'viewAllLabel', type: 'text', label: 'Texto do "ver todos"' },
    {
      name: 'posts',
      type: 'array',
      label: 'Artigos',
      labels: { singular: 'Artigo', plural: 'Artigos' },
      maxRows: 3,
      fields: [
        { name: 'tag', type: 'text', label: 'Assunto' },
        { name: 'title', type: 'text', label: 'Título', required: true },
        { name: 'excerpt', type: 'textarea', label: 'Resumo' },
        {
          name: 'meta',
          type: 'text',
          label: 'Leitura e data',
          admin: { description: 'Ex.: "8 min de leitura · 12 jul 2026".' },
        },
      ],
    },
  ],
}
