import { expect, test, type APIRequestContext } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogFixtures, seedCatalogFixtures, type FixtureProduct } from './catalogFixtures'
import { deleteDocsCreatedSince } from './cleanup'
import { refreshDevCache, refreshPage, refreshProductPage } from './devCache'

/**
 * O catálogo do e2e (tests/helpers/catalogFixtures.ts) num spec que monta carrinhos: as
 * páginas dos `products` (cache por slug, com os ids de agora) e os `paths` que o spec abre
 * (o dev compila cada rota na 1ª visita).
 */
type CatalogPages = { products: Pick<FixtureProduct, 'slug'>[]; paths?: string[] }

/**
 * Grava o que falta do catálogo e, se gravou algo, regrava o cache do dev (a API local grava
 * sem revalidar: a loja seguiria com a página guardada); depois regrava e compila as páginas.
 */
export async function seedCatalogPages(
  request: APIRequestContext,
  { products, paths = [] }: CatalogPages,
) {
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  for (const { slug } of products) {
    expect(await refreshProductPage(request, slug), slug).toBe(200)
  }
  for (const path of paths) {
    expect(await refreshPage(request, path), path).toBe(200)
  }
}

/**
 * Apaga os documentos da rodada (criados desde `startedAt`: os carrinhos e os clientes, que
 * apontam para os produtos, saem antes do catálogo), o catálogo, e regrava o cache do dev: as
 * páginas dos `products` passam a 404.
 */
export async function deleteCatalogPages(
  request: APIRequestContext,
  startedAt: Date,
  { products }: CatalogPages,
) {
  const payload = await getPayload({ config })
  await deleteDocsCreatedSince(startedAt)
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  for (const { slug } of products) {
    expect(await refreshProductPage(request, slug), slug).toBe(404)
  }
}

/**
 * O `beforeAll` (`seedCatalogPages`) e o `afterAll` (`deleteCatalogPages`, com o que a rodada
 * criou desde a carga do spec) do catálogo do e2e. Chamar no topo do spec.
 */
export function registerCatalogFixtures(pages: CatalogPages) {
  const startedAt = new Date()
  test.beforeAll(async ({ request }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
    test.setTimeout(120_000)
    await seedCatalogPages(request, pages)
  })
  test.afterAll(async ({ request }) => {
    test.setTimeout(120_000)
    await deleteCatalogPages(request, startedAt, pages)
  })
}
