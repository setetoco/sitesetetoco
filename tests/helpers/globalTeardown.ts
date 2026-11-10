import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogFixtures } from './catalogFixtures'
import { deleteRealGuidePhoto } from './productPhoto'

/**
 * Fim da rodada do Playwright (e2e e perf): as linhas do catálogo do e2e
 * (tests/helpers/catalogFixtures.ts, gravadas pelo `webServer` antes de subir)
 * saem do banco de TESTE mesmo com `--grep` (sem a spec do catálogo), rodada
 * abortada ou depois dos retries. O `afterAll` de tests/e2e/catalog.e2e.spec.ts
 * também apaga, porque precisa regravar o cache do dev em seguida (os outros
 * testes da rodada não veem a categoria); apagar de novo aqui não faz nada. A
 * foto de verdade da meta de velocidade do produto (tests/helpers/productPhoto.ts)
 * sai também, do banco e do Cloudinary. O ambiente de teste já veio do config
 * (`loadTestEnv`).
 */
export default async function globalTeardown(): Promise<void> {
  const payload = await getPayload({ config })
  // Antes do catálogo: foto do 13 com id de verdade não sairia com as linhas sem arquivo.
  await deleteRealGuidePhoto(payload)
  await deleteCatalogFixtures(payload)
}
