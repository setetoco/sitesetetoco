import type { Config, DateField } from 'payload'

const CELL = '@/components/admin/AdminDates#AdminDateCell'
const METADATA = '@/components/admin/AdminDates#AdminTimestamps'

/** Extensão visual aplicada depois do e-commerce, inclusive a pedidos e transações. */
export function adminDatesPlugin(config: Config): Config {
  return {
    ...config,
    collections: config.collections?.map((collection) => {
      if (collection.admin?.hidden === true) return collection
      const fields = [...collection.fields]
      if (collection.timestamps !== false) {
        for (const name of ['updatedAt', 'createdAt'] as const) {
          if (fields.some((f) => 'name' in f && f.name === name)) continue
          fields.push({
            name,
            type: 'date',
            index: true,
            label: ({ t }) => t(name === 'createdAt' ? 'general:createdAt' : 'general:updatedAt'),
            admin: { hidden: true, disableBulkEdit: true },
          })
        }
      }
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
