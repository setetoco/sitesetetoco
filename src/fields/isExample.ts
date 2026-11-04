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

/** Aviso no painel dos blocos que só existem como exemplo (ainda sem dados reais). */
export const EXAMPLE_ONLY_DESCRIPTION =
  'Bloco só de exemplo: aparece apenas no ambiente de desenvolvimento, com o selo EXEMPLO. Nunca vai para o site no ar.'
