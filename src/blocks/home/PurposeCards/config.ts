import type { Block, Field } from 'payload'

import { link } from '@/fields/link'

/** Link padrão do cartão: a loja inteira; no painel, o dono aponta para o filtro certo. */
const DEFAULT_URL = '/shop'

/** `link()` sem rótulo (o texto do link é campo próprio) e, por padrão, URL da loja. */
function purposeLink(): Field {
  const field = link({ appearances: false, disableLabel: true })
  if (field.type !== 'group') return field
  return {
    ...field,
    fields: field.fields.map((child): Field => {
      if (child.type === 'row') {
        return {
          ...child,
          fields: child.fields.map((f) =>
            f.type === 'radio' && f.name === 'type' ? { ...f, defaultValue: 'custom' } : f,
          ),
        }
      }
      return child.type === 'text' && child.name === 'url'
        ? { ...child, defaultValue: DEFAULT_URL }
        : child
    }),
  }
}

/** "Compre por finalidade" (`.fin` de home.html): até 4 cartões livres (título, texto, link e foto). */
export const PurposeCards: Block = {
  slug: 'purposeCards',
  interfaceName: 'PurposeCardsBlock',
  labels: { singular: 'Compre por finalidade', plural: 'Blocos "Compre por finalidade"' },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      defaultValue: 'Compre por finalidade',
    },
    {
      name: 'subtitle',
      type: 'text',
      label: 'Subtítulo',
      defaultValue: 'Do jeito que você precisa — não pelo nome do produto.',
    },
    {
      name: 'cards',
      type: 'array',
      label: 'Cartões',
      labels: { singular: 'Cartão', plural: 'Cartões' },
      maxRows: 4,
      fields: [
        { name: 'title', type: 'text', label: 'Título', required: true },
        { name: 'text', type: 'textarea', label: 'Texto' },
        {
          name: 'linkLabel',
          type: 'text',
          label: 'Texto do link',
          admin: { description: 'Ex.: "Escolher o Orixá". A seta aparece sozinha.' },
        },
        purposeLink(),
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          label: 'Foto',
          admin: {
            description:
              'Cortada em 4:3. Sem foto (ou sem o id do Cloudinary), aparece o desenho provisório.',
          },
        },
      ],
    },
  ],
}
