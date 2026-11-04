import type { CheckboxField } from 'payload'

export function isExampleField(): CheckboxField {
  return {
    name: 'isExample',
    type: 'checkbox',
    label: 'Conteúdo de exemplo',
    defaultValue: false,
    admin: {
      description: 'Só aparece no ambiente de desenvolvimento, com o selo EXEMPLO.',
    },
  }
}
