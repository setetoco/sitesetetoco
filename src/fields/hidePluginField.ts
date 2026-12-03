import type { Field } from 'payload'

/**
 * Tira do painel (`admin.hidden`) um campo que vem do plugin de e-commerce e a loja não
 * usa, procurando também dentro das abas. O campo continua no schema e no banco (apagar é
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
      return { ...field, tabs: field.tabs.map((tab) => ({ ...tab, fields: hide(tab.fields) })) }
    })
  const result = hide(fields)
  if (!found) {
    throw new Error(
      `hidePluginField: campo "${name}" não encontrado (o plugin de e-commerce mudou).`,
    ) // check-launch-ok: nome do campo do plugin, erro de programação, nunca chega ao cliente
  }
  return result
}
