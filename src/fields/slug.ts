import type { Field, FieldHook, TextFieldSingleValidation } from 'payload'
import { slugField } from 'payload'

type SlugOptions = NonNullable<Parameters<typeof slugField>[0]>

/**
 * Slug em pt-BR: minúsculas, sem acento nem cedilha, hífen entre palavras. O
 * `slugify` padrão do Payload só aceita ASCII ("Oxalá" viraria "oxal").
 */
export const slugifyPt = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** `slugField` do Payload com rótulo e `slugify` em pt-BR (o padrão mostra "Slug" e perde acentos). */
export const slugPt = (options: Omit<SlugOptions, 'overrides' | 'slugify'> = {}) =>
  slugField({
    ...options,
    slugify: ({ valueToSlugify }) => slugifyPt(valueToSlugify ?? ''),
    overrides: (field) => ({
      ...field,
      fields: field.fields.map((f): Field => {
        if ('name' in f && f.name === 'generateSlug' && f.type === 'checkbox') {
          // O hook do Payload grava slug "" num rascunho sem título (tela "criar", autosave):
          // o índice único recusaria o 2º rascunho. Vazio vira null (vários nulos podem).
          const beforeChange = (f.hooks?.beforeChange ?? []).map(
            (hook): typeof hook =>
              async (args) => {
                const result = await hook(args)
                if (args.data && args.data.slug === '') args.data.slug = null
                return result
              },
          )
          return { ...f, hooks: { ...f.hooks, beforeChange } }
        }
        if (!('name' in f) || f.name !== 'slug' || f.type !== 'text' || f.hasMany) return f
        // No create o hook `generateSlug` normaliza o valor; no update ele só roda com o
        // checkbox marcado, então slug editado à mão precisa chegar já no formato.
        const validate: TextFieldSingleValidation = (value, { operation }) => {
          if (!value) return 'Preencha o endereço na loja (slug).'
          if (operation !== 'create' && value !== slugifyPt(value)) {
            return 'Use só letras minúsculas sem acento, números e hífen.'
          }
          return true
        }
        // O `generateSlug` do Payload roda no beforeChange em paralelo à validação deste campo:
        // pela API local (seed, scripts) um create só com o nome chegava vazio ao `validate`.
        const source = options.useAsSlug ?? 'title'
        const fillFromTitle: FieldHook = ({ data, operation, value }) =>
          operation === 'create' && !value && typeof data?.[source] === 'string' && data[source]
            ? slugifyPt(data[source])
            : value
        const hooks = {
          ...f.hooks,
          beforeValidate: [...(f.hooks?.beforeValidate ?? []), fillFromTitle],
        }
        return { ...f, label: 'Endereço na loja (slug)', validate, hooks }
      }),
    }),
  })
