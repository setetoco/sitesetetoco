/**
 * Dá slug às linhas de Orixás, Finalidades e Materiais criadas antes do campo
 * existir (slug nulo), gerado do nome como no painel. Só preenche o que está
 * vazio: não apaga nem sobrescreve nada, e pode rodar de novo.
 *
 * Banco de dev: `node --import=tsx/esm scripts/backfill-catalog-slugs.ts`
 * Banco de teste: o mesmo com `--test` (lê `.env.test` como os testes).
 */
import 'dotenv/config'

import type { Payload } from 'payload'

import { slugifyPt } from '../src/fields/slug'

const collections = ['orixas', 'purposes', 'materials'] as const

type Counts = Record<(typeof collections)[number], number>

/** Preenche os slugs nulos; devolve quantas linhas cada lista recebeu. */
export async function backfillCatalogSlugs(payload: Payload): Promise<Counts> {
  const counts = { orixas: 0, purposes: 0, materials: 0 }
  for (const collection of collections) {
    const { docs } = await payload.find({
      collection,
      where: { slug: { exists: false } },
      depth: 0,
      pagination: false,
    })
    for (const doc of docs) {
      await payload.update({
        collection,
        id: doc.id,
        // `generateSlug: false`: como num documento criado no painel, renomear não troca o slug.
        data: { slug: slugifyPt(doc.title), generateSlug: false },
        // roda fora do Next: revalidar a home lançaria erro
        context: { disableRevalidate: true },
      })
      counts[collection]++
    }
  }
  return counts
}

// Executa só como CLI; importável pelos testes.
if (import.meta.main) {
  if (process.argv.includes('--test')) {
    const { loadTestEnv } = await import('../tests/helpers/testEnv')
    loadTestEnv()
  }
  // Depois do ambiente: o Payload lê o DATABASE_URL ao carregar a config.
  const { getPayload } = await import('payload')
  const { default: config } = await import('../src/payload.config')
  const payload = await getPayload({ config })
  const counts = await backfillCatalogSlugs(payload)
  payload.logger.info(`Slugs preenchidos: ${JSON.stringify(counts)}`)
  process.exit(0)
}
