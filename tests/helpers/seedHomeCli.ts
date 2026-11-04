/**
 * Grava a home do protótipo (`seedHome`) no banco de TESTE: o `webServer` do
 * e2e e do perf roda isto antes do `pnpm dev`. Não apaga nada e pode rodar
 * de novo. Uso: `pnpm exec tsx tests/helpers/seedHomeCli.ts`.
 */
import 'dotenv/config'

import { getPayload } from 'payload'

import { loadTestEnv } from './testEnv'

// Antes de importar a config: o Payload lê o DATABASE_URL ao carregar.
loadTestEnv()

const { default: config } = await import('../../src/payload.config')
const { seedHome } = await import('../../src/endpoints/seed/seedHome')

const payload = await getPayload({ config })
await seedHome(payload)
payload.logger.info('Home do protótipo gravada no banco de teste.')
process.exit(0)
