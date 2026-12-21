import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionConfig,
  type Field,
} from 'payload'

import { checkRole } from '@/access/utilities'
import { idOf } from '@/lib/product/stock'

/** Quantos endereços salvos uma conta guarda (P-1731). */
export const MAX_ADDRESSES = 20
/** O maior texto de cada campo do endereço (nome, rua, cidade, telefone...). */
export const ADDRESS_FIELD_MAX = 200
export const TOO_MANY_ADDRESSES = `Você já tem ${MAX_ADDRESSES} endereços salvos. Apague um para salvar outro.`

/**
 * O endereço novo da cliente só entra se a conta tem menos de `MAX_ADDRESSES`. Conta a dona que o
 * hook do plugin acabou de gravar (a de quem pede, não a do corpo). O servidor (Local API: seed,
 * scripts) e o admin não têm teto. Dois pedidos ao mesmo tempo podem passar os dois do teto por
 * pouco: o limite por IP da `/api` segura a conta.
 */
const limitAddresses: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation !== 'create' || req.payloadAPI === 'local' || checkRole(['admin'], req.user)) {
    return data
  }
  const customer = idOf(data.customer)
  if (customer === undefined) return data
  const { totalDocs } = await req.payload.count({
    collection: 'addresses',
    where: { customer: { equals: customer } },
    req,
  })
  if (totalDocs >= MAX_ADDRESSES) throw new APIError(TOO_MANY_ADDRESSES, 400)
  return data
}

/** Todo campo de texto do endereço com teto de tamanho. */
const withMaxLength = (fields: Field[]): Field[] =>
  fields.map((field) =>
    field.type === 'text' ? { ...field, maxLength: ADDRESS_FIELD_MAX } : field,
  )

/**
 * A coleção de endereços do plugin com teto: no máximo `MAX_ADDRESSES` por conta e
 * `ADDRESS_FIELD_MAX` caracteres por campo. Sem eles, uma conta gravava endereços sem fim, de
 * qualquer tamanho, e cada leitura da lista os trazia todos (P-1731).
 */
export function withAddressLimits(collection: CollectionConfig): CollectionConfig {
  return {
    ...collection,
    fields: withMaxLength(collection.fields),
    hooks: {
      ...collection.hooks,
      beforeChange: [...(collection.hooks?.beforeChange ?? []), limitAddresses],
    },
  }
}
