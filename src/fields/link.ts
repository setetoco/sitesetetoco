import type { Field, TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

import { deepMerge } from '@/utilities/deepMerge'

/** Esquemas que um link pode usar; o resto (`javascript:`, `data:`…) rodaria código no navegador. */
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

export const LINK_URL_MESSAGE =
  'Use um endereço que comece com https://, http://, mailto:, tel:, / (página da loja) ou #.'

/** Base fictícia: um caminho ou âncora que continua nela não sai da loja. */
const STORE = 'http://loja.invalid'

/**
 * Endereço de link do painel, que vira `href` na loja: caminho da loja (`/…`) ou âncora
 * (`#…`) que o navegador resolve dentro da loja (`//`, `/\` e afins levam a outro site), ou
 * URL com esquema seguro. A validação padrão (campo obrigatório) vale antes.
 */
export const validateLinkUrl: TextFieldSingleValidation = (value, args) => {
  const base = text(value, args)
  if (base !== true || value == null || value === '') return base
  if (typeof value !== 'string') return LINK_URL_MESSAGE
  const url = value.trim()
  try {
    if (url.startsWith('/') || url.startsWith('#')) {
      return new URL(url, STORE).origin === STORE ? true : LINK_URL_MESSAGE
    }
    return SAFE_PROTOCOLS.has(new URL(url).protocol) ? true : LINK_URL_MESSAGE
  } catch {
    return LINK_URL_MESSAGE
  }
}

export type LinkAppearances = 'default' | 'outline'

const appearanceOptions: Record<LinkAppearances, { label: string; value: string }> = {
  default: {
    label: 'Padrão',
    value: 'default',
  },
  outline: {
    label: 'Contorno',
    value: 'outline',
  },
}

type LinkType = (options?: {
  appearances?: LinkAppearances[] | false
  disableLabel?: boolean
  /** Link que pode ficar vazio: destino e texto deixam de ser obrigatórios (o componente o omite). */
  optional?: boolean
  overrides?: Record<string, unknown>
}) => Field

export const link: LinkType = ({
  appearances,
  disableLabel = false,
  optional = false,
  overrides = {},
} = {}) => {
  const linkResult: Field = {
    name: 'link',
    type: 'group',
    label: 'Link',
    admin: {
      hideGutter: true,
    },
    fields: [
      {
        type: 'row',
        fields: [
          {
            name: 'type',
            type: 'radio',
            label: 'Tipo',
            admin: {
              layout: 'horizontal',
              width: '50%',
            },
            defaultValue: 'reference',
            options: [
              {
                label: 'Página do site',
                value: 'reference',
              },
              {
                label: 'Endereço (URL)',
                value: 'custom',
              },
            ],
          },
          {
            name: 'newTab',
            type: 'checkbox',
            admin: {
              style: {
                alignSelf: 'flex-end',
              },
              width: '50%',
            },
            label: 'Abrir em nova aba',
          },
        ],
      },
    ],
  }

  const linkTypes: Field[] = [
    {
      name: 'reference',
      type: 'relationship',
      admin: {
        condition: (_, siblingData) => siblingData?.type === 'reference',
      },
      label: 'Página',
      maxDepth: 1,
      relationTo: ['pages'],
      required: !optional,
    },
    {
      name: 'url',
      type: 'text',
      admin: {
        condition: (_, siblingData) => siblingData?.type === 'custom',
      },
      label: 'URL',
      required: !optional,
      validate: validateLinkUrl,
    },
  ]

  if (!disableLabel) {
    linkResult.fields.push({
      type: 'row',
      fields: [
        ...(linkTypes.map((linkType) => ({
          ...linkType,
          admin: { ...linkType.admin, width: '50%' },
        })) as Field[]),
        {
          name: 'label',
          type: 'text',
          admin: {
            width: '50%',
          },
          label: 'Texto do link',
          required: !optional,
        },
      ],
    })
  } else {
    linkResult.fields = [...linkResult.fields, ...linkTypes]
  }

  if (appearances !== false) {
    let appearanceOptionsToUse = [appearanceOptions.default, appearanceOptions.outline]

    if (appearances) {
      appearanceOptionsToUse = appearances.map((appearance) => appearanceOptions[appearance])
    }

    linkResult.fields.push({
      name: 'appearance',
      type: 'select',
      label: 'Aparência',
      admin: {
        description: 'Como o link aparece na página.',
      },
      defaultValue: 'default',
      options: appearanceOptionsToUse,
    })
  }

  return deepMerge(linkResult, overrides)
}
