import type { Block } from 'payload'

export const MediaBlock: Block = {
  slug: 'mediaBlock',
  interfaceName: 'MediaBlock',
  fields: [
    {
      name: 'media',
      type: 'upload',
      label: 'Imagem ou vídeo',
      relationTo: 'media',
      required: true,
    },
  ],
  labels: {
    plural: 'Mídias',
    singular: 'Mídia',
  },
}
