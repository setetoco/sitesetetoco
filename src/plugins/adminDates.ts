import type { Config, DateField } from 'payload'

const CELL = '@/components/admin/AdminDates#AdminDateCell'
const METADATA = '@/components/admin/AdminDates#AdminTimestamps'

const TIMESTAMPS = ['updatedAt', 'createdAt'] as const

/**
 * Só o servidor grava as datas: nenhum pedido de fora as escolhe, nem o da dona do registro nem
 * o do admin (o Payload, sozinho, aceita a `createdAt` que vier no corpo). Na restauração de uma
 * versão o dado vem do banco, não do pedido: ali a data passa, senão a versão restaurada como
 * rascunho ficaria sem data de criação e não publicaria mais.
 */
const SERVER_ONLY: NonNullable<DateField['access']> = {
  create: () => false,
  update: ({ req }) => req?.context?.isRestoringVersion === true,
}

/**
 * Aplicada depois do e-commerce, inclusive a pedidos e transações: as datas fechadas para
 * pedidos de fora, em toda coleção, e a extensão visual do painel, nas que ele mostra.
 */
export function adminDatesPlugin(config: Config): Config {
  return {
    ...config,
    collections: config.collections?.map((collection) => {
      const fields = [...collection.fields]
      if (collection.timestamps !== false) {
        for (const name of TIMESTAMPS) {
          const at = fields.findIndex((f) => 'name' in f && f.name === name)
          const own = fields[at]
          if (own?.type === 'date') {
            fields[at] = { ...own, access: { ...own.access, ...SERVER_ONLY } }
            continue
          }
          if (own) continue
          fields.push({
            name,
            type: 'date',
            index: true,
            label: ({ t }) => t(name === 'createdAt' ? 'general:createdAt' : 'general:updatedAt'),
            access: SERVER_ONLY,
            admin: { hidden: true, disableBulkEdit: true },
          })
        }
      }
      if (collection.admin?.hidden === true) return { ...collection, fields }
      return {
        ...collection,
        admin: {
          ...collection.admin,
          components: {
            ...collection.admin?.components,
            edit: {
              ...collection.admin?.components?.edit,
              beforeDocumentControls: [
                ...(collection.admin?.components?.edit?.beforeDocumentControls ?? []),
                METADATA,
              ],
            },
          },
        },
        fields: fields.map((field) =>
          field.type === 'date' && !field.admin?.components?.Cell
            ? ({
                ...field,
                admin: {
                  ...field.admin,
                  components: { ...field.admin?.components, Cell: CELL },
                },
              } as DateField)
            : field,
        ),
      }
    }),
  }
}
