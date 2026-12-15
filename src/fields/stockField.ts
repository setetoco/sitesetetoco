import type { Field } from 'payload'

/**
 * O campo `inventory` do plugin com o "Ajustar estoque" no painel
 * (src/components/admin/StockField.tsx). Fora da edição em massa: lá o painel mostraria o
 * campo comum e salvar descartaria o número (`keepRealStock`). Duplicar começa sem estoque: a
 * cópia não tem nenhuma unidade na prateleira. Os outros campos passam como vieram.
 */
export const withStockField = (field: Field): Field =>
  'name' in field && field.name === 'inventory' && field.type === 'number'
    ? {
        ...field,
        admin: {
          ...field.admin,
          disableBulkEdit: true,
          components: {
            ...field.admin?.components,
            Field: '@/components/admin/StockField#StockField',
          },
        },
        hooks: {
          ...field.hooks,
          beforeDuplicate: [...(field.hooks?.beforeDuplicate ?? []), () => 0],
        },
      }
    : field
