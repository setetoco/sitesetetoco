/**
 * Grava a home do protótipo (`seedHome`) no banco de TESTE: o `webServer` do
 * e2e e do perf roda isto antes do `pnpm dev`. Não apaga nada e pode rodar
 * de novo. Uso: `pnpm exec tsx tests/helpers/seedHomeCli.ts`. Com
 * `--real-announcement` (só o `test:perf`), soma ao cabeçalho um aviso real
 * (tests/helpers/realAnnouncement.ts). Com `--catalog-fixtures` (e2e e
 * `test:perf`), grava também o catálogo do e2e (tests/helpers/catalogFixtures.ts),
 * antes de o servidor subir e cachear o catálogo. Grava sempre o global "Frete"
 * do seed (sem o CEP de origem, a cotação do carrinho responde "agora não").
 */
import 'dotenv/config'

import { getPayload } from 'payload'

import { loadTestEnv } from './testEnv'

// Antes de importar a config: o Payload lê o DATABASE_URL ao carregar.
loadTestEnv()

const { default: config } = await import('../../src/payload.config')
const { seedHome } = await import('../../src/endpoints/seed/seedHome')
const { shippingSettingsData } = await import('../../src/endpoints/seed')
const { REAL_ANNOUNCEMENT } = await import('./realAnnouncement')
const { seedCatalogFixtures } = await import('./catalogFixtures')

const payload = await getPayload({ config })
await seedHome(payload)
await payload.updateGlobal({ slug: 'shipping', data: shippingSettingsData })
if (process.argv.includes('--real-announcement')) {
  const header = await payload.findGlobal({ slug: 'header', depth: 0 })
  await payload.updateGlobal({
    slug: 'header',
    data: {
      announcements: [
        ...(header.announcements ?? []),
        { text: REAL_ANNOUNCEMENT, isExample: false },
      ],
    },
    context: { disableRevalidate: true },
  })
}
if (process.argv.includes('--catalog-fixtures')) await seedCatalogFixtures(payload)
payload.logger.info('Home do protótipo gravada no banco de teste.')
process.exit(0)
