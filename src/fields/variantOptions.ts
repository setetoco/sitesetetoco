import type { Field, RelationshipFieldManyValidation, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { slugifyPt } from '@/lib/slug'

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
  if (
    !('name' in field) ||
    field.name !== 'options' ||
    field.type !== 'relationship' ||
    !field.hasMany
  )
    return field
  const original = field.validate as RelationshipFieldManyValidation | undefined
  const validate: RelationshipFieldManyValidation = async (value, args) => {
    const fromPlugin = original ? await original(value, args) : true
    if (fromPlugin !== true) return fromPlugin

    const { req, data } = args
    const productID = idOf((data as { product?: unknown } | undefined)?.product)
    const optionIDs = (Array.isArray(value) ? value : [])
      .map(idOf)
      .filter((id): id is ID => id !== undefined)
    if (!productID || optionIDs.length === 0) return true // o plugin já reprovou esses casos

    const product = await req.payload.findByID({
      collection: 'products',
      id: productID,
      depth: 0,
      req,
    })
    const typeIDs = (product.variantTypes ?? [])
      .map(idOf)
      .filter((id): id is ID => id !== undefined)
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

/**
 * Valor da opção único por tipo de variação, comparado como slug pt-BR: a
 * página de produto põe esse slug no endereço (`?variacao=verde-musgo`), e
 * "Verde Musgo" e "verde-musgo" dariam o mesmo endereço, e "---" não daria
 * endereço nenhum. Sem coluna nova: consulta as outras opções do mesmo tipo
 * (a própria, ao editar, não conta).
 */
export function withUniqueOptionValue(field: Field): Field {
  if (!('name' in field) || field.name !== 'value' || field.type !== 'text' || field.hasMany)
    return field
  const validate: TextFieldSingleValidation = async (value, args) => {
    const required = text(value, args)
    if (required !== true || !value) return required
    const slug = slugifyPt(value)
    if (slug === '') return 'Use ao menos uma letra ou número.' // "---" daria `?variacao=` vazio

    const { req, data, id } = args
    const typeID = idOf((data as { variantType?: unknown } | undefined)?.variantType)
    if (typeID === undefined) return true // `variantType` é obrigatório: o Payload já reprova

    const { docs: siblings } = await req.payload.find({
      collection: 'variantOptions',
      depth: 0,
      pagination: false,
      select: { value: true },
      where: {
        and: [
          { variantType: { equals: typeID } },
          ...(id === undefined ? [] : [{ id: { not_equals: id } }]),
        ],
      },
      req,
    })
    return siblings.some((option) => slugifyPt(option.value) === slug)
      ? 'Já existe uma opção com esse valor neste tipo de variação.'
      : true
  }
  const description =
    'Aparece no endereço da página (ex.: ?variacao=verde). Use um valor por opção.'
  return { ...field, admin: { ...field.admin, description }, validate } as Field
}
