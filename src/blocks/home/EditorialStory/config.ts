import type { Block } from 'payload'

import { isExampleField } from '@/fields/isExample'
import { link } from '@/fields/link'

/** "A história por trás" (`.story` de home.html): um produto contado meio texto, meio foto. */
export const EditorialStory: Block = {
  slug: 'editorialStory',
  interfaceName: 'EditorialStoryBlock',
  labels: { singular: 'História de produto', plural: 'Histórias de produto' },
  fields: [
    { name: 'kicker', type: 'text', label: 'Linha acima do título' },
    { name: 'title', type: 'text', label: 'Título', required: true },
    { name: 'text', type: 'textarea', label: 'Texto' },
    {
      name: 'priceFromCents',
      type: 'number',
      label: 'Preço "a partir de" (em centavos)',
      min: 0,
      admin: { description: 'Em centavos: 5990 = R$ 59,90. Vazio: sem preço.' },
    },
    // os dois podem ficar vazios: o componente só mostra o que tem texto e destino
    link({
      appearances: false,
      optional: true,
      overrides: { name: 'primaryLink', label: 'Botão' },
    }),
    link({
      appearances: false,
      optional: true,
      overrides: { name: 'secondaryLink', label: 'Link secundário' },
    }),
    {
      name: 'image',
      type: 'upload',
      relationTo: 'media',
      label: 'Foto',
      admin: {
        description:
          'Preenche a metade do bloco. Sem foto (ou sem o id do Cloudinary), aparece o desenho provisório.',
      },
    },
    isExampleField(),
  ],
}
