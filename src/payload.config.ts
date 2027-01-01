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
import { adminOnlyJobStats } from '@/access/adminOnlyJobStats'
import { adminOnlyPreferences } from '@/access/adminOnlyPreferences'
import { closedJobs } from '@/access/closedJobs'
import { Categories } from '@/collections/Categories'
import { Materials } from '@/collections/Materials'
import { Media } from '@/collections/Media'
import { Orixas } from '@/collections/Orixas'
import { Pages } from '@/collections/Pages'
import { PaymentEvents } from '@/collections/PaymentEvents'
import { StockMovements } from '@/collections/StockMovements'
import { Purposes } from '@/collections/Purposes'
import { Users } from '@/collections/Users'
import { validateLinkUrl } from '@/fields/link'
import { Catalog } from '@/globals/Catalog'
import { Footer } from '@/globals/Footer'
import { Header } from '@/globals/Header'
import { Shipping } from '@/globals/Shipping'
import { emailAdapter } from '@/lib/email'
import { cleanRestErrors } from '@/lib/http/cleanRestErrors'
import { capRestReads } from '@/lib/http/readCaps'
import { TIME_ZONE } from '@/lib/locale'
import { rateLimitTable } from '@/lib/rateLimit/table'
import { paymentJobs } from '@/payments/jobs'
import { failedAlertEndpoints } from '@/payments/jobs/failedAlerts'
import { getServerSideURL } from '@/utilities/getURL'
import { plugins } from './plugins'
import { searchTextIndex } from './plugins/search'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    components: {
      // A mensagem da tela de login e as boas-vindas do painel, da loja.
      beforeLogin: ['@/components/BeforeLogin#BeforeLogin'],
      beforeDashboard: ['@/components/BeforeDashboard#BeforeDashboard'],
      views: {
        // O "esqueci a senha" do painel leva à tela da loja, que passa pelo anti-robô
        // (src/lib/auth/passwordReset.ts).
        forgot: { Component: '@/components/admin/ForgotPasswordView#ForgotPasswordView' },
      },
    },
    dateFormat: 'dd/MM/yyyy HH:mm',
    timezones: {
      defaultTimezone: TIME_ZONE,
    },
    user: Users.slug,
  },
  collections: [
    Users,
    Pages,
    Categories,
    Orixas,
    Purposes,
    Materials,
    Media,
    PaymentEvents,
    StockMovements,
  ],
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
  // O "Já resolvi" dos avisos por e-mail que não saíram (src/components/BeforeDashboard/).
  endpoints: failedAlertEndpoints,
  // Resend em produção; nos testes e sem a chave, nunca envia (src/lib/email.ts, P-1201).
  email: emailAdapter(),
  globals: [Header, Footer, Catalog, Shipping],
  // A loja usa só a REST: a GraphQL fica desligada (as rotas do template saíram).
  graphQL: { disable: true },
  // Fila do pagamento: o que acontece depois do pedido e a conferência (src/payments/jobs/).
  jobs: paymentJobs,
  i18n: {
    fallbackLanguage: 'pt',
    supportedLanguages: { pt },
    translations: {
      pt: ecommercePt,
    },
  },
  plugins,
  secret: process.env.PAYLOAD_SECRET || '',
  // Endereço público: link absoluto no e-mail do "esqueci a senha" e lista `csrf` (o cookie de
  // login só vale vindo da própria loja).
  serverURL: getServerSideURL(),
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // Sem `sharp` no Payload: o Cloudinary recorta e redimensiona as fotos.
})
  .then(adminOnlyDocumentLocks)
  .then(adminOnlyJobStats)
  .then(closedJobs)
  .then(adminOnlyPreferences)
  // Por último: o teto das leituras e o erro limpo valem também para o que os plugins e o Payload
  // criaram.
  .then(capRestReads)
  .then(cleanRestErrors)
