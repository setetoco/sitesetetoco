import type { Block } from 'payload'

import { EXAMPLE_ONLY_DESCRIPTION } from '@/fields/isExample'

/** Newsletter "Assine e ganhe" (`.news` de home.html): o envio não guarda nada, só mostra o sucesso. */
export const Newsletter: Block = {
  slug: 'newsletter',
  interfaceName: 'NewsletterBlock',
  labels: { singular: 'Newsletter (exemplo)', plural: 'Blocos de newsletter (exemplo)' },
  fields: [
    { name: 'kicker', type: 'text', label: 'Linha acima do título' },
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
      admin: {
        description: `${EXAMPLE_ONLY_DESCRIPTION} O formulário não envia nem guarda o e-mail.`,
      },
    },
    { name: 'text', type: 'textarea', label: 'Texto' },
    { name: 'buttonLabel', type: 'text', label: 'Texto do botão', required: true },
    { name: 'note', type: 'text', label: 'Aviso abaixo do campo' },
    {
      name: 'successMessage',
      type: 'text',
      label: 'Mensagem de sucesso',
      required: true,
    },
  ],
}
