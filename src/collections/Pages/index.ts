import type { CollectionConfig } from 'payload'

import { Banner } from '@/blocks/Banner/config'
import { Carousel } from '@/blocks/Carousel/config'
import { ThreeItemGrid } from '@/blocks/ThreeItemGrid/config'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { isAdmin } from '@/access/isAdmin'
import { Archive } from '@/blocks/ArchiveBlock/config'
import { CallToAction } from '@/blocks/CallToAction/config'
import { Content } from '@/blocks/Content/config'
import { FormBlock } from '@/blocks/Form/config'
import { MediaBlock } from '@/blocks/MediaBlock/config'
import { CategoryIcons } from '@/blocks/home/CategoryIcons/config'
import { FeatureCards } from '@/blocks/home/FeatureCards/config'
import { HeroOrixas } from '@/blocks/home/HeroOrixas/config'
import { ProductShowcase } from '@/blocks/home/ProductShowcase/config'
import { PurposeCards } from '@/blocks/home/PurposeCards/config'
import { EditorialStory } from '@/blocks/home/EditorialStory/config'
import { WeeklyOffers } from '@/blocks/home/WeeklyOffers/config'
import { SocialProof } from '@/blocks/home/SocialProof/config'
import { BlogTeaser } from '@/blocks/home/BlogTeaser/config'
import { Newsletter } from '@/blocks/home/Newsletter/config'
import { hero } from '@/fields/hero'
import { slugPt } from '@/fields/slug'
import { adminOrPublishedStatus } from '@/access/adminOrPublishedStatus'
import { TIME_ZONE } from '@/lib/locale'
import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'
import { revalidatePage, revalidateDelete } from './hooks/revalidatePage'

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Página', plural: 'Páginas' },
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: adminOrPublishedStatus,
    // Rascunho e histórico só no painel: sem isto, qualquer conta logada lê as versões.
    readVersions: isAdmin,
    update: isAdmin,
  },
  admin: {
    group: 'Conteúdo',
    defaultColumns: ['title', 'slug', 'updatedAt'],
    livePreview: {
      url: ({ data, req }) =>
        generatePreviewPath({
          slug: data?.slug,
          collection: 'pages',
          req,
        }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'pages',
        req,
      }),
    useAsTitle: 'title',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Título',
      required: true,
    },
    {
      name: 'publishedOn',
      type: 'date',
      label: 'Publicado em',
      timezone: {
        defaultTimezone: TIME_ZONE,
        supportedTimezones: [{ label: 'São Paulo', value: TIME_ZONE }],
        // Fuso fixo da loja, virtual: nenhum campo/coluna novo no banco.
        override: ({ baseField }) => ({
          ...baseField,
          virtual: true,
          hooks: { afterRead: [() => TIME_ZONE] },
        }),
      },
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'dd/MM/yyyy HH:mm',
          timeFormat: 'HH:mm',
        },
        position: 'sidebar',
      },
      hooks: {
        beforeChange: [
          ({ siblingData, value }) => {
            if (siblingData._status === 'published' && !value) {
              return new Date()
            }
            return value
          },
        ],
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [hero],
          label: 'Destaque',
        },
        {
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              label: 'Seções',
              labels: { singular: 'Seção', plural: 'Seções' },
              blocks: [
                CategoryIcons,
                HeroOrixas,
                FeatureCards,
                ProductShowcase,
                PurposeCards,
                EditorialStory,
                WeeklyOffers,
                SocialProof,
                BlogTeaser,
                Newsletter,
                CallToAction,
                Content,
                MediaBlock,
                Archive,
                Carousel,
                ThreeItemGrid,
                Banner,
                FormBlock,
              ],
            },
          ],
          label: 'Conteúdo',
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
    slugPt(),
  ],
  hooks: {
    afterChange: [revalidatePage],
    afterDelete: [revalidateDelete],
  },
  versions: {
    drafts: {
      autosave: true,
    },
    maxPerDoc: 50,
  },
}
