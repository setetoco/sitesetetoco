import type { GlobalConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { publicAccess } from '@/access/publicAccess'
import { validatePriceLimits, validateSynonymGroups } from '@/lib/catalog/settings'

import { revalidateGlobal } from './hooks/revalidateGlobal'

/** Linhas como chegam ao `validate` (o Payload tipa como `unknown[]`). */
type PriceLimitRow = { value?: number | null } | null | undefined
type SynonymRow =
  { terms?: ({ term?: string | null } | null | undefined)[] | null } | null | undefined

/**
 * Ajustes do catálogo que o dono edita: os limites das faixas do filtro de
 * preço e os grupos de sinônimos da busca. A loja lê com `getCatalogSettings`
 * (tag `catalog`, que o salvar limpa).
 */
export const Catalog: GlobalConfig = {
  slug: 'catalog',
  label: 'Catálogo',
  admin: { group: 'Catálogo' },
  access: {
    read: publicAccess,
    update: isAdmin,
  },
  hooks: {
    afterChange: [revalidateGlobal('catalog')],
  },
  fields: [
    {
      name: 'priceLimits',
      type: 'array',
      label: 'Limites das faixas de preço (R$)',
      labels: { singular: 'Limite', plural: 'Limites' },
      admin: {
        description:
          'Valores inteiros em reais, em ordem crescente (de 1 a 5). Ex.: 50, 100 e 200 viram "Até R$ 50", "R$ 50 a R$ 100", "R$ 100 a R$ 200" e "Acima de R$ 200".',
      },
      validate: (rows) =>
        validatePriceLimits(((rows ?? []) as PriceLimitRow[]).map((row) => row?.value)),
      fields: [{ name: 'value', type: 'number', label: 'Valor (R$)', required: true }],
    },
    {
      name: 'synonyms',
      type: 'array',
      label: 'Sinônimos da busca',
      labels: { singular: 'Grupo', plural: 'Grupos' },
      admin: {
        description:
          'Cada grupo junta termos que a busca trata como iguais (ex.: Iemanjá e Janaína). Pelo menos 2 termos por grupo.',
      },
      validate: (groups) =>
        validateSynonymGroups(
          ((groups ?? []) as SynonymRow[]).map((group) => ({
            terms: (group?.terms ?? []).map((row) => ({ term: row?.term ?? '' })),
          })),
        ),
      fields: [
        {
          name: 'terms',
          type: 'array',
          label: 'Termos',
          labels: { singular: 'Termo', plural: 'Termos' },
          fields: [{ name: 'term', type: 'text', label: 'Termo', required: true }],
        },
      ],
    },
  ],
}
