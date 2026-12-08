import type { CheckboxField, Field, NumberFieldSingleValidation } from 'payload'

/**
 * Preço em centavos inteiros. O plugin de e-commerce não valida nada no preço;
 * aqui, produto ou variação **publicado** precisa de preço ativo, inteiro e
 * maior que zero. Rascunho pode ficar sem preço. Produto com variações também
 * precisa: é o preço base, o "a partir de" quando nenhuma variação está à venda
 * (com alguma à venda, vale a menor delas: `lowestPriceCents`).
 */
const validPriceWhenPublished: NumberFieldSingleValidation = (value, { data, siblingData }) => {
  if (value != null && typeof value !== 'number') return 'Preço inválido.'
  if ((data as { _status?: string } | undefined)?._status !== 'published') return true
  const enabled = (siblingData as { priceInBRLEnabled?: boolean } | undefined)?.priceInBRLEnabled
  if (!enabled || typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    return 'Para publicar, o preço precisa estar ativo, em centavos inteiros e maior que zero.'
  }
  return true
}

/**
 * O campo de preço fica oculto (e sem validação) quando a caixa "ativar preço" está
 * desmarcada, então a caixa também é validada: publicado exige preço ativo.
 */
const priceEnabledWhenPublished: CheckboxField['validate'] = (value, { data }) =>
  (data as { _status?: string } | undefined)?._status === 'published' && !value
    ? 'Para publicar, o preço em R$ precisa estar ativo.'
    : true

/** Aplica as validações a `priceInBRLEnabled` e `priceInBRL` onde estiverem (o plugin os põe dentro de grupo e linha). */
export function withPriceValidation(fields: Field[]): Field[] {
  return fields.map((field): Field => {
    if (
      'name' in field &&
      field.name === 'priceInBRL' &&
      field.type === 'number' &&
      !field.hasMany
    ) {
      return { ...field, validate: validPriceWhenPublished }
    }
    if ('name' in field && field.name === 'priceInBRLEnabled' && field.type === 'checkbox') {
      return { ...field, validate: priceEnabledWhenPublished }
    }
    if (field.type === 'tabs') {
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({ ...tab, fields: withPriceValidation(tab.fields) })),
      }
    }
    if ('fields' in field && Array.isArray(field.fields)) {
      return { ...field, fields: withPriceValidation(field.fields) } as Field
    }
    return field
  })
}
