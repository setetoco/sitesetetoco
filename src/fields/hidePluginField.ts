import type { Field } from 'payload'

const isHidden = (field: Field) =>
  (field.admin as { hidden?: boolean } | undefined)?.hidden === true

/**
 * Tira do painel (`admin.hidden`) um campo que vem do plugin de e-commerce e a loja não
 * usa, procurando também dentro das abas; a aba que só tinha esse campo some junto. O campo continua no schema e no banco (apagar é
 * migração, etapa 16). Para na subida se o campo não existir: o plugin mudou, e o painel
 * não pode voltar a mostrá-lo em silêncio.
 */
export function hidePluginField(fields: Field[], name: string): Field[] {
  let found = false
  const hide = (list: Field[]): Field[] =>
    list.map((field): Field => {
      if ('name' in field && field.name === name) {
        found = true
        return { ...field, admin: { ...field.admin, hidden: true } } as Field
      }
      if (field.type !== 'tabs') return field
      return {
        ...field,
        tabs: field.tabs.map((tab) => {
          const tabFields = hide(tab.fields)
          // A aba que ficou sem nenhum campo à vista some também (o Payload a mostraria vazia).
          const empty = tabFields.length > 0 && tabFields.every(isHidden)
          const changed = tabFields.some((f, i) => f !== tab.fields[i])
          return empty && changed
            ? { ...tab, fields: tabFields, admin: { ...tab.admin, condition: () => false } }
            : { ...tab, fields: tabFields }
        }),
      }
    })
  const result = hide(fields)
  if (!found) {
    throw new Error(
      `hidePluginField: campo "${name}" não encontrado (o plugin de e-commerce mudou).`, // check-launch-ok: nome do campo do plugin, erro de programação, nunca chega ao cliente
    )
  }
  return result
}
