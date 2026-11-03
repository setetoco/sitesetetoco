import type { Field, RelationshipFieldManyValidation } from 'payload'

type ID = number | string
const idOf = (value: unknown): ID | undefined => {
  const raw = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value
  return typeof raw === 'number' || typeof raw === 'string' ? raw : undefined
}

/**
 * Variação coerente com o produto: exatamente uma opção para cada tipo de
 * variação do produto e nenhuma opção de outro tipo. O plugin só confere a
 * quantidade de opções e combinações repetidas; a API aceitaria "Preta +
 * Branca" numa variação ou uma cor num produto sem cor. A página de produto
 * (etapa 8) parte de "1 opção por tipo".
 */
export function withVariantOptionsValidation(field: Field): Field {
  if (!('name' in field) || field.name !== 'options' || field.type !== 'relationship' || !field.hasMany) return field
  const original = field.validate as RelationshipFieldManyValidation | undefined
  const validate: RelationshipFieldManyValidation = async (value, args) => {
    const fromPlugin = original ? await original(value, args) : true
    if (fromPlugin !== true) return fromPlugin

    const { req, data } = args
    const productID = idOf((data as { product?: unknown } | undefined)?.product)
    const optionIDs = (Array.isArray(value) ? value : []).map(idOf).filter((id): id is ID => id !== undefined)
    if (!productID || optionIDs.length === 0) return true // o plugin já reprovou esses casos

    const product = await req.payload.findByID({ collection: 'products', id: productID, depth: 0, req })
    const typeIDs = (product.variantTypes ?? []).map(idOf).filter((id): id is ID => id !== undefined)
    const { docs: options } = await req.payload.find({
      collection: 'variantOptions',
      depth: 0,
      pagination: false,
      where: { id: { in: optionIDs } },
      req,
    })

    const seen = new Map<ID, number>()
    for (const option of options) {
      const typeID = idOf(option.variantType)
      if (typeID === undefined || !typeIDs.includes(typeID)) {
        return `A opção "${option.label}" não é de um tipo de variação deste produto.`
      }
      seen.set(typeID, (seen.get(typeID) ?? 0) + 1)
    }
    if (typeIDs.some((typeID) => (seen.get(typeID) ?? 0) !== 1)) {
      return 'Escolha exatamente uma opção para cada tipo de variação do produto.'
    }
    return true
  }
  return { ...field, validate } as Field
}
