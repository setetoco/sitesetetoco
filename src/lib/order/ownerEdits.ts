import type { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import type { CollectionConfig, Field, SelectField } from 'payload'

/** O que o dono muda à mão no pedido (D-0100). O resto é da loja. */
const OWNER_FIELDS = ['status', 'delivery']

/**
 * O andamento sem o "devolvido" na escolha: só o Mercado Pago diz que o dinheiro voltou, e a loja o grava na
 * marca `paymentIssue`. O Payload também o recusa ao salvar. A opção continua no banco (tirá-la é migração,
 * etapa 16). Só os valores: o rótulo do plugin é uma função, que não vai ao navegador, e a tela quebraria.
 */
const withoutRefunded = (field: SelectField): Field =>
  ({
    ...field,
    filterOptions: ({ options }) =>
      options
        .map((option) => (typeof option === 'object' ? option.value : option))
        .filter((value) => value !== 'refunded'),
  }) as SelectField

/**
 * O pedido no painel e na API: ninguém o cria nem o apaga, e o admin muda só o andamento e o endereço de
 * entrega. Nos outros campos, o valor gravado fica, e a tela os mostra só para olhar; o que nascer depois já
 * nasce fechado. A loja (Local API, que não confere acesso) segue gravando. Para na subida se o plugin mudar
 * os 2 campos.
 */
export const withOwnerEdits =
  (override: CollectionOverride): CollectionOverride =>
  async (args) =>
    ownerEdits(await override(args))

function ownerEdits(collection: CollectionConfig): CollectionConfig {
  const missing = new Set(OWNER_FIELDS)
  const lock = (fields: Field[]): Field[] =>
    fields.map((field): Field => {
      if (field.type === 'ui') return field
      if (field.type === 'tabs') {
        return { ...field, tabs: field.tabs.map((tab) => ({ ...tab, fields: lock(tab.fields) })) }
      }
      if (!('name' in field) || !field.name) {
        return 'fields' in field ? ({ ...field, fields: lock(field.fields) } as Field) : field
      }
      if (missing.delete(field.name)) {
        return field.type === 'select' ? withoutRefunded(field) : field
      }
      return { ...field, access: { ...field.access, update: () => false } } as Field
    })
  const fields = lock(collection.fields)
  if (missing.size > 0) {
    throw new Error(`ownerEdits: campo "${[...missing].join('", "')}" não encontrado em orders.`)
  }
  return {
    ...collection,
    access: { ...collection.access, create: () => false, delete: () => false },
    fields,
  }
}
