import type { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import type { CollectionConfig, Field, SelectField, SelectFieldValidation } from 'payload'
import { select } from 'payload/shared'

import { isAdmin } from '@/access/isAdmin'
import { isDocumentOwner } from '@/access/isDocumentOwner'

/**
 * O que o dono muda à mão no pedido (D-0100): o andamento, o endereço e a liberação do alerta de
 * fraude depois de conferir a compra (D-0115; a caixa só pede, quem grava é `releaseFraudAlert`).
 * O resto é da loja.
 */
const OWNER_FIELDS = ['status', 'delivery', 'fraudRelease']

/** Vazio, o pedido cancelado voltaria a dizer "Pagamento aprovado" à cliente. */
const statusRequired: SelectFieldValidation = (value, args) =>
  value ? select(value, args) : 'Escolha o andamento do pedido.'

/**
 * O andamento que o dono escolhe, com o lembrete do dinheiro:
 * - nunca vazio, também no servidor. Conferido ao salvar, porque `required` mudaria o banco (etapa 16);
 * - sem o "devolvido": só o Mercado Pago diz que o dinheiro voltou, e a loja o grava na marca `paymentIssue`. O
 *   Payload também o recusa ao salvar. A opção continua no banco (tirá-la é migração). O filtro devolve só os
 *   valores: o rótulo do plugin é uma função, que não vai ao navegador, e a tela quebraria.
 */
const ownerStatus = (field: SelectField): Field =>
  ({
    ...field,
    admin: {
      ...field.admin,
      isClearable: false,
      // Texto do dono (26/12/2026).
      description: 'Cancelar não devolve o dinheiro. Reembolse no Mercado Pago.',
    },
    validate: statusRequired,
    filterOptions: ({ options }) =>
      options
        .map((option) => (typeof option === 'object' ? option.value : option))
        .filter((value) => value !== 'refunded'),
  }) as SelectField

/**
 * O pedido no painel e na API: ninguém o cria nem o apaga, só o admin e a dona o leem, e o admin
 * muda só o andamento, o endereço de entrega e a liberação do alerta de fraude. Nos outros campos, o valor gravado fica, e a tela
 * os mostra só para olhar; o que nascer depois já nasce fechado. A loja (Local API, que não
 * confere acesso) segue gravando. Para na subida se o plugin mudar os 2 campos.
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
        return field.type === 'select' ? ownerStatus(field) : field
      }
      return { ...field, access: { ...field.access, update: () => false } } as Field
    })
  const fields = lock(collection.fields)
  if (missing.size > 0) {
    throw new Error(`ownerEdits: campo "${[...missing].join('", "')}" não encontrado em orders.`)
  }
  return {
    ...collection,
    access: {
      ...collection.access,
      // Escritas aqui, não herdadas do plugin: uma versão nova dele não as afrouxa sem ninguém ver.
      read: isDocumentOwner,
      update: isAdmin,
      create: () => false,
      delete: () => false,
    },
    fields,
  }
}
