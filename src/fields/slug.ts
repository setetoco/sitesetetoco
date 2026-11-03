import { slugField } from 'payload'

type SlugOptions = NonNullable<Parameters<typeof slugField>[0]>

/** `slugField` do Payload com rótulo em pt-BR: o padrão mostra "Slug" no painel. */
export const slugPt = (options: Omit<SlugOptions, 'overrides'> = {}) =>
  slugField({
    ...options,
    overrides: (field) => ({
      ...field,
      fields: field.fields.map((f) =>
        'name' in f && f.name === 'slug' ? { ...f, label: 'Endereço na loja (slug)' } : f,
      ),
    }),
  })
