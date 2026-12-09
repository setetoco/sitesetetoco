import type { FormFieldBlock } from '@payloadcms/plugin-form-builder/types'

/** Campos de texto livre ou de escolha: começam no valor padrão do painel ou vazios. */
const TEXT_START = new Set(['country', 'email', 'select', 'state', 'text', 'textarea'])

/**
 * Valores iniciais do formulário do painel. Campo sem valor próprio (mensagem,
 * número) fica de fora sem apagar os anteriores.
 */
export const buildInitialFormState = (fields: FormFieldBlock[] | null | undefined) =>
  (fields ?? []).reduce<Record<string, unknown>>((initial, field) => {
    // Sem padrão, `false`: um `null` iria ao envio e o servidor recusaria (valor obrigatório).
    if (field.blockType === 'checkbox')
      return { ...initial, [field.name]: field.defaultValue ?? false }
    if (TEXT_START.has(field.blockType) && 'name' in field)
      return { ...initial, [field.name]: ('defaultValue' in field && field.defaultValue) || '' }
    return initial
  }, {})
