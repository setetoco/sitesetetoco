/**
 * Põe no índice de busca (coleção `search`) os produtos publicados que ainda não
 * estão nele (os de antes do plugin) e acerta o texto de quem já está. Rascunho
 * e lixeira ficam de fora. Não apaga nada e pode rodar de novo: não repete linha.
 * O produto não muda: nem versão nova, nem revalidação.
 *
 * Banco de dev: `node --import=tsx/esm scripts/backfill-search-index.ts`
 * Banco de teste: o mesmo com `--test` (lê `.env.test` como os testes).
 */
import 'dotenv/config'

import type { Payload } from 'payload'

import type { Product } from '../src/payload-types'
import { buildSearchText, searchTextQuery } from '../src/plugins/search'

type Counts = { created: number; updated: number }

/** Cria a linha que falta e refaz o texto que mudou; devolve quantas linhas de cada. */
export async function backfillSearchIndex(payload: Payload): Promise<Counts> {
  // roda fora do Next: revalidar lançaria erro
  const context = { disableRevalidate: true }
  // Produtos antes das linhas: um produto criado no meio já vem com a linha dele (plugin) e fica de fora.
  const { docs } = await payload.find({
    collection: 'products',
    where: { _status: { equals: 'published' } },
    pagination: false,
    ...searchTextQuery,
  })
  const products = docs as Product[]
  const { docs: rows } = await payload.find({
    collection: 'search',
    where: { 'doc.relationTo': { equals: 'products' } },
    depth: 0,
    pagination: false,
  })
  const rowOf = new Map(rows.map((row) => [row.doc.value as number, row]))

  const counts = { created: 0, updated: 0 }
  for (const product of products) {
    const data = { title: product.title, searchText: buildSearchText(product) }
    const row = rowOf.get(product.id)
    if (!row) {
      await payload.create({
        collection: 'search',
        data: { ...data, doc: { relationTo: 'products', value: product.id }, priority: 0 },
        depth: 0,
        context,
      })
      counts.created++
    } else if (row.title !== data.title || row.searchText !== data.searchText) {
      await payload.update({ collection: 'search', id: row.id, data, depth: 0, context })
      counts.updated++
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
  const counts = await backfillSearchIndex(payload)
  payload.logger.info(`Índice de busca: ${JSON.stringify(counts)}`)
  process.exit(0)
}
