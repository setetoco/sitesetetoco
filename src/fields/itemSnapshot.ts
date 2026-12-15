import type { ArrayField, Field, NumberFieldSingleValidation } from 'payload'

/** Centavos inteiros e maiores que zero; vazio passa (itens antigos não têm o retrato). */
const validUnitPrice: NumberFieldSingleValidation = (value) =>
  value == null || (typeof value === 'number' && Number.isInteger(value) && value > 0)
    ? true
    : 'Preço unitário na compra precisa ser em centavos inteiros e maior que zero.'

const snapshotFields: Field[] = [
  { name: 'title', type: 'text', label: 'Nome na compra', admin: { readOnly: true } },
  {
    name: 'variantTitle',
    type: 'text',
    label: 'Variação na compra',
    admin: { readOnly: true },
  },
  {
    name: 'unitPrice',
    type: 'number',
    label: 'Preço unitário na compra (centavos)',
    admin: { readOnly: true },
    validate: validUnitPrice,
  },
]

const isItems = (field: Field): field is ArrayField =>
  field.type === 'array' && field.name === 'items'

/**
 * Retrato do item na compra: nome, variação ("Cor: Branca") e preço unitário (centavos) gravados na
 * transação e copiados para o pedido, para que editar o produto depois não mude
 * um pedido antigo. O plugin de e-commerce põe o array `items` na 1ª aba de
 * `transactions` e `orders`; se ele não estiver lá, o plugin mudou: erro na subida.
 * `unitPrice` é o preço de tabela por unidade, sem o desconto do Pix (o total pago é o `amount` do pedido).
 */
export function withItemSnapshot(fields: Field[]): Field[] {
  let found = false
  const result = fields.map((field): Field => {
    if (found || field.type !== 'tabs') return field
    const [first, ...rest] = field.tabs
    if (!first?.fields.some(isItems)) return field
    found = true
    const tabFields = first.fields.map((f) =>
      isItems(f) ? { ...f, fields: [...f.fields, ...snapshotFields] } : f,
    )
    return { ...field, tabs: [{ ...first, fields: tabFields }, ...rest] }
  })
  if (!found) {
    throw new Error(
      'withItemSnapshot: array "items" não encontrado na 1ª aba (o plugin de e-commerce mudou).', // check-launch-ok: nome do campo do plugin, erro de programação, nunca chega ao cliente
    )
  }
  return result
}
