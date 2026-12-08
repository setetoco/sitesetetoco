// Carrega o .env também fora do Next (knip, CLI do Payload): as variáveis do Cloudinary são validadas na subida.
import 'dotenv/config'

import { postgresAdapter } from '@payloadcms/db-postgres'
import {
  BoldFeature,
  EXPERIMENTAL_TableFeature,
  IndentFeature,
  ItalicFeature,
  LinkFeature,
  OrderedListFeature,
  UnderlineFeature,
  UnorderedListFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { pt } from '@payloadcms/translations/languages/pt'
import { ptTranslations as ecommercePt } from '@payloadcms/plugin-ecommerce/translations/languages/pt'
import { fileURLToPath } from 'url'

import { adminOnlyDocumentLocks } from '@/access/adminOnlyDocumentLocks'
import { Categories } from '@/collections/Categories'
import { Materials } from '@/collections/Materials'
import { Media } from '@/collections/Media'
import { Orixas } from '@/collections/Orixas'
import { Pages } from '@/collections/Pages'
import { Purposes } from '@/collections/Purposes'
import { Users } from '@/collections/Users'
import { validateLinkUrl } from '@/fields/link'
import { Catalog } from '@/globals/Catalog'
import { Footer } from '@/globals/Footer'
import { Header } from '@/globals/Header'
import { Shipping } from '@/globals/Shipping'
import { TIME_ZONE } from '@/lib/locale'
import { rateLimitTable } from '@/lib/rateLimit/table'
import { plugins } from './plugins'
import { searchTextIndex } from './plugins/search'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    components: {
      // The `BeforeLogin` component renders a message that you see while logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below and the import `BeforeLogin` statement on line 15.
      beforeLogin: ['@/components/BeforeLogin#BeforeLogin'],
      // The `BeforeDashboard` component renders the 'welcome' block that you see after logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below and the import `BeforeDashboard` statement on line 15.
      beforeDashboard: ['@/components/BeforeDashboard#BeforeDashboard'],
    },
    dateFormat: 'dd/MM/yyyy HH:mm',
    timezones: {
      defaultTimezone: TIME_ZONE,
    },
    user: Users.slug,
  },
  collections: [Users, Pages, Categories, Orixas, Purposes, Materials, Media],
  db: postgresAdapter({
    // busca tolerante a erro de digitação (índice `search`, src/plugins/search.ts); o acento
    // sai no JS (`normalizePhrase`), sem `unaccent`: uma extensão a menos no Neon de produção
    extensions: ['pg_trgm'],
    afterSchemaInit: [searchTextIndex],
    // contadores do limite de pedidos por IP (src/lib/rateLimit/)
    beforeSchemaInit: [rateLimitTable],
    pool: {
      connectionString: process.env.DATABASE_URL || '',
      // Conexões por servidor (o padrão do `pg`, agora à vista) e prazo para conseguir uma:
      // sem prazo, um pedido espera para sempre quando todas estão ocupadas.
      max: 10,
      connectionTimeoutMillis: 10_000,
    },
  }),
  editor: lexicalEditor({
    features: () => {
      return [
        UnderlineFeature(),
        BoldFeature(),
        ItalicFeature(),
        OrderedListFeature(),
        UnorderedListFeature(),
        LinkFeature({
          enabledCollections: ['pages'],
          fields: ({ defaultFields }) => {
            const defaultFieldsWithoutUrl = defaultFields.filter((field) => {
              if ('name' in field && field.name === 'url') return false
              return true
            })

            return [
              ...defaultFieldsWithoutUrl,
              {
                name: 'url',
                type: 'text',
                admin: {
                  condition: ({ linkType }) => linkType !== 'internal',
                },
                label: ({ t }) => t('fields:enterURL'),
                required: true,
                validate: validateLinkUrl,
              },
            ]
          },
        }),
        IndentFeature(),
        EXPERIMENTAL_TableFeature(),
      ]
    },
  }),
  //email: nodemailerAdapter(),
  endpoints: [],
  globals: [Header, Footer, Catalog, Shipping],
  // A loja usa só a REST: a GraphQL fica desligada (as rotas do template saíram).
  graphQL: { disable: true },
  i18n: {
    fallbackLanguage: 'pt',
    supportedLanguages: { pt },
    translations: {
      pt: ecommercePt,
    },
  },
  plugins,
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // Sharp is now an optional dependency -
  // if you want to resize images, crop, set focal point, etc.
  // make sure to install it and pass it to the config.
  // sharp,
}).then(adminOnlyDocumentLocks)
