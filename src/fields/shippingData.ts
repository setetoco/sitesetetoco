import type { Field, NumberFieldSingleValidation, TextFieldSingleValidation } from 'payload'
import { number, text } from 'payload/shared'

/**
 * Dados de envio: a cotação do frete (Melhor Envio) precisa de peso e medidas do
 * pacote e o pedido, do SKU. Produto sem variações e cada variação **publicados**
 * precisam de SKU e de peso e medidas maiores que zero; produto com variações não
 * precisa dos seus (vale o de cada variação). Rascunho pode ficar sem (padrão de
 * `src/fields/price.ts`). O peso, quando preenchido, é sempre um número inteiro de gramas, em
 * rascunho também: "0,35" (quem pensou em quilos) cotaria o frete de um pacote de 0,35 g, abaixo
 * do custo. As medidas aceitam vírgula (a cotação arredonda para cima).
 */
export const SHIPPING_DATA_MESSAGE =
  'Para publicar, preencha SKU, peso e medidas (do pacote já embalado).'

export const WEIGHT_MESSAGE = 'Informe o peso em gramas, com número inteiro.'

type Scope = 'product' | 'variant'

const SIZE_FIELDS = ['weight', 'height', 'width', 'length']

/** Grupo "Envio" do painel, igual no produto e na variação; sem nome, os campos ficam na raiz. */
export const shippingFields = (): Field => ({
  type: 'collapsible',
  label: 'Envio',
  admin: { description: 'Peso e medidas do pacote já embalado' },
  fields: [
    {
      name: 'weight',
      type: 'number',
      label: 'Peso (g)',
      min: 0,
      admin: { description: 'Em gramas, sem vírgula. Ex.: 350.' },
    },
    {
      type: 'row',
      fields: [
        { name: 'height', type: 'number', label: 'Altura (cm)', min: 0 },
        { name: 'width', type: 'number', label: 'Largura (cm)', min: 0 },
        { name: 'length', type: 'number', label: 'Comprimento (cm)', min: 0 },
      ],
    },
  ],
})

const required = (data: unknown, scope: Scope): boolean => {
  const doc = data as { _status?: string; enableVariants?: boolean } | undefined
  if (doc?._status !== 'published') return false
  return scope === 'variant' || doc.enableVariants !== true
}

// A validação padrão do Payload (tamanho do texto, mínimo 0) continua valendo antes da regra de publicar.
const skuValidation =
  (scope: Scope): TextFieldSingleValidation =>
  (value, args) => {
    const base = text(value, args)
    if (base !== true) return base
    if (!required(args.data, scope)) return true
    return typeof value === 'string' && value.trim() !== '' ? true : SHIPPING_DATA_MESSAGE
  }

const sizeValidation =
  (scope: Scope, name: string): NumberFieldSingleValidation =>
  (value, args) => {
    const base = number(value, args)
    if (base !== true) return base
    if (name === 'weight' && typeof value === 'number' && !Number.isInteger(value)) {
      return WEIGHT_MESSAGE
    }
    if (!required(args.data, scope)) return true
    return typeof value === 'number' && value > 0 ? true : SHIPPING_DATA_MESSAGE
  }

/** Aplica a regra de publicar a `sku`, `weight`, `height`, `width` e `length` onde estiverem. */
export function withShippingValidation(fields: Field[], scope: Scope): Field[] {
  return fields.map((field): Field => {
    if ('name' in field && field.name === 'sku' && field.type === 'text' && !field.hasMany) {
      return { ...field, validate: skuValidation(scope) }
    }
    if (
      'name' in field &&
      SIZE_FIELDS.includes(field.name) &&
      field.type === 'number' &&
      !field.hasMany
    ) {
      return { ...field, validate: sizeValidation(scope, field.name) }
    }
    if ('fields' in field && Array.isArray(field.fields)) {
      return { ...field, fields: withShippingValidation(field.fields, scope) } as Field
    }
    return field
  })
}
