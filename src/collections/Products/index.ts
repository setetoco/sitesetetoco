import { withPriceValidation } from '@/fields/price'
import { slugPt } from '@/fields/slug'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'
import {
  BoldFeature,
  FixedToolbarFeature,
  HeadingFeature,
  HorizontalRuleFeature,
  InlineToolbarFeature,
  lexicalEditor,
  OrderedListFeature,
  ParagraphFeature,
  UnorderedListFeature,
} from '@payloadcms/richtext-lexical'
import { DefaultDocumentIDType, Field, Where } from 'payload'

import { revalidateShowcaseOnChange, revalidateShowcaseOnDelete } from './revalidateShowcase'

export const ProductsCollection: CollectionOverride = ({ defaultCollection }) => ({
  ...defaultCollection,
  admin: {
    ...defaultCollection?.admin,
    defaultColumns: ['title', 'enableVariants', '_status', 'variants.variants'],
    livePreview: {
      url: ({ data, req }) =>
        generatePreviewPath({
          slug: data?.slug,
          collection: 'products',
          req,
        }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'products',
        req,
      }),
    useAsTitle: 'title',
    group: 'Loja',
  },
  // A vitrine da home lê o produto: salvar ou apagar o publicado a revalida.
  hooks: {
    ...defaultCollection?.hooks,
    afterChange: [...(defaultCollection?.hooks?.afterChange ?? []), revalidateShowcaseOnChange],
    afterDelete: [...(defaultCollection?.hooks?.afterDelete ?? []), revalidateShowcaseOnDelete],
  },
  defaultPopulate: {
    ...defaultCollection?.defaultPopulate,
    title: true,
    slug: true,
    variantOptions: true,
    variants: true,
    enableVariants: true,
    gallery: true,
    priceInBRL: true,
    // os cartões da home leem o "a partir de" do catálogo (getCatalog), não do join
    // `variants` (10 por padrão); estes campos ficam para quem lê o produto populado
    _status: true,
    priceInBRLEnabled: true,
    deletedAt: true,
    inventory: true,
    meta: true,
  },
  fields: [
    { name: 'title', type: 'text', label: 'Nome', required: true },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [
            {
              name: 'description',
              type: 'richText',
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                    FixedToolbarFeature(),
                    InlineToolbarFeature(),
                    HorizontalRuleFeature(),
                  ]
                },
              }),
              label: false,
              required: false,
            },
            {
              name: 'gallery',
              type: 'array',
              label: 'Galeria',
              labels: { singular: 'Foto', plural: 'Fotos' },
              minRows: 1,
              // `minRows` não vale para lista vazia: produto publicado precisa de foto (docs/design.md).
              validate: (value, { data }) =>
                (data as { _status?: string } | undefined)?._status === 'published' &&
                !(Array.isArray(value) && value.length > 0)
                  ? 'Para publicar, o produto precisa de pelo menos uma foto.'
                  : true,
              fields: [
                {
                  name: 'image',
                  type: 'upload',
                  label: 'Imagem',
                  relationTo: 'media',
                  required: true,
                },
                {
                  name: 'variantOption',
                  type: 'relationship',
                  label: 'Variação (opcional)',
                  relationTo: 'variantOptions',
                  admin: {
                    condition: (data) => {
                      return data?.enableVariants === true && data?.variantTypes?.length > 0
                    },
                  },
                  filterOptions: ({ data }) => {
                    if (data?.enableVariants && data?.variantTypes?.length) {
                      const variantTypeIDs = data.variantTypes.map(
                        (item: DefaultDocumentIDType | { id?: DefaultDocumentIDType } | null) => {
                          if (typeof item === 'object' && item?.id) {
                            return item.id
                          }
                          return item
                        },
                      ) as DefaultDocumentIDType[]

                      if (variantTypeIDs.length === 0)
                        return {
                          variantType: {
                            in: [],
                          },
                        }

                      const query: Where = {
                        variantType: {
                          in: variantTypeIDs,
                        },
                      }

                      return query
                    }

                    return {
                      variantType: {
                        in: [],
                      },
                    }
                  },
                },
              ],
            },
          ],
          label: 'Conteúdo',
        },
        {
          fields: [
            // The plugin's `enableVariants` checkbox has no default; null breaks the admin list cell.
            // Preço: o plugin não valida; publicado exige preço ativo, inteiro e > 0 (src/fields/price.ts).
            ...withPriceValidation(
              defaultCollection.fields.map((field) =>
                'name' in field && field.name === 'enableVariants' && field.type === 'checkbox'
                  ? { ...field, defaultValue: false }
                  : field,
              ),
            ),
            {
              name: 'origin',
              type: 'text',
              label: 'Origem',
              admin: { description: 'Onde o produto é feito. Ex.: Brasil' },
            },
            {
              name: 'safetyNotice',
              type: 'textarea',
              label: 'Aviso de segurança',
              admin: {
                description:
                  'Aparece em destaque na página. Obrigatório por lei (CDC art. 31) para produto com risco, como vela (fogo) ou objeto cortante.',
              },
            },
            {
              name: 'usageCare',
              type: 'richText',
              label: 'Uso e cuidados',
              admin: { description: 'Como usar e conservar. Não prescreva prática religiosa.' },
              // texto simples: sem título, link nem mídia (a página do produto dá o estilo)
              editor: lexicalEditor({
                features: () => [
                  ParagraphFeature(),
                  BoldFeature(),
                  UnorderedListFeature(),
                  OrderedListFeature(),
                  FixedToolbarFeature(),
                  InlineToolbarFeature(),
                ],
              }),
            },
            // Único entre produtos; a variação tem o seu (índice separado, decisão em docs/stack.md).
            { name: 'sku', type: 'text', label: 'SKU', unique: true, index: true },
            {
              type: 'collapsible',
              label: 'Envio',
              fields: [
                { name: 'weight', type: 'number', label: 'Peso (g)', min: 0 },
                {
                  type: 'row',
                  fields: [
                    { name: 'height', type: 'number', label: 'Altura (cm)', min: 0 },
                    { name: 'width', type: 'number', label: 'Largura (cm)', min: 0 },
                    { name: 'length', type: 'number', label: 'Comprimento (cm)', min: 0 },
                  ],
                },
              ],
            },
          ],
          label: 'Detalhes do produto',
        },
        {
          name: 'meta',
          label: 'SEO',
          fields: [
            OverviewField({
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
              imagePath: 'meta.image',
            }),
            MetaTitleField({
              hasGenerateFn: true,
            }),
            MetaImageField({
              relationTo: 'media',
            }),

            MetaDescriptionField({}),
            PreviewField({
              // if the `generateUrl` function is configured
              hasGenerateFn: true,

              // field paths to match the target field for data
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
            }),
          ],
        },
      ],
    },
    {
      name: 'categories',
      type: 'relationship',
      admin: {
        position: 'sidebar',
        sortOptions: 'title',
      },
      hasMany: true,
      label: 'Categorias',
      relationTo: 'categories',
    },
    ...(
      [
        ['orixas', 'Orixás'],
        ['purposes', 'Finalidades'],
        ['materials', 'Materiais'],
      ] as const
    ).map(([relationTo, label]): Field => ({
      name: relationTo,
      type: 'relationship',
      admin: { position: 'sidebar', sortOptions: 'title' },
      hasMany: true,
      label,
      relationTo,
    })),
    slugPt(),
  ],
})
