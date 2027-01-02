import type { Field } from 'payload'

/**
 * Troca a célula da lista (`admin.components.Cell`) de um campo do plugin de e-commerce, no 1º
 * nível da coleção. Para na subida se o campo não existir: o plugin mudou, e a lista não pode
 * voltar à célula dele em silêncio.
 */
export function withPluginFieldCell(fields: Field[], name: string, cell: string): Field[] {
  let found = false
  const result = fields.map((field): Field => {
    if (!('name' in field) || field.name !== name) return field
    found = true
    // `as Field`: é o mesmo campo, só com a célula trocada; o tipo da união não segue o espalhamento.
    return {
      ...field,
      admin: { ...field.admin, components: { ...field.admin?.components, Cell: cell } },
    } as Field
  })
  if (!found) {
    throw new Error(
      `withPluginFieldCell: campo "${name}" não encontrado (o plugin de e-commerce mudou).`, // check-launch-ok: nome do campo do plugin, erro de programação, nunca chega ao cliente
    )
  }
  return result
}
