import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
} from '../helpers/catalogFixtures'
import {
  CLS_BUDGET,
  INP_BUDGET_MS,
  LCP_BUDGET_MS,
  measures,
  openSlowPhone,
  scrollToFooterAndBack,
  settle,
} from '../helpers/slowPhone'

/**
 * Página de categoria no build de produção (`pnpm test:perf`), com as mesmas
 * metas e o mesmo celular lento da home: a categoria do e2e
 * (tests/helpers/catalogFixtures.ts, 14 publicados = 2 páginas), gravada pelo
 * `webServer` antes do build (`seedHomeCli.ts --catalog-fixtures`).
 *
 * INP: no celular (abaixo de `lg`) os filtros ficam na gaveta. A interação de
 * filtro é marcar Ogum dentro dela: é onde o celular faz o trabalho do filtro
 * (`runCatalogQuery` sobre a lista enxuta, contagens e "Ver N produtos"), sem
 * navegar (só "Ver N produtos" navega). Para chegar nela, o toque em "Filtrar"
 * (abre a gaveta) também é medido: os dois contam, como no INP de verdade.
 *
 * No fim, as linhas do catálogo saem do banco de teste (como no e2e). O
 * servidor de produção não percebe: o catálogo e a vitrine da home ficam no
 * cache dele (1 h), cheios desde a 1ª visita (playwright.perf.config.ts).
 */
const url = `http://localhost:3000/categoria/${FIXTURE_CATEGORY.slug}`

const PUBLISHED = FIXTURE_PRODUCTS.filter((item) => !item.draft)
const OGUM = PUBLISHED.filter((item) => item.orixa === 'ogum')

/** A categoria de verdade está na tela (sem isso, "rápida" não prova nada). */
async function expectRealCategory(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIXTURE_CATEGORY.title)
  await expect(page.locator('#resultados').getByRole('status')).toHaveText(
    `${PUBLISHED.length} produtos`,
  )
}

/** Celular lento na categoria de verdade. */
async function openCategory(page: Page) {
  await openSlowPhone(page, url)
  await expectRealCategory(page)
}

test.beforeAll(async ({ request }) => {
  // Servidor recém-ligado: a 1ª resposta abre a conexão com o banco e enche o cache do catálogo.
  expect((await request.get(url)).status()).toBe(200)
})

test.afterAll(async () => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(120_000)
  await deleteCatalogFixtures(await getPayload({ config }))
})

test('celular lento: LCP ≤ 2500 ms e CLS ≤ 0,1 rolando até o rodapé e voltando', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openCategory(page)
  await settle(page)
  // LCP antes de rolar: a rolagem encerra a medida
  const { lcp, lcpElement } = await measures(page)
  console.log(`LCP ${lcp.toFixed(0)} ms (${lcpElement})`)
  expect(lcp, `LCP em ${lcpElement}`).toBeGreaterThan(0)
  // soft: com o LCP estourado, o CLS ainda é medido e aparece no relatório
  expect.soft(lcp, `LCP em ${lcpElement}`).toBeLessThanOrEqual(LCP_BUDGET_MS)

  const { reachedFooter, backAtTop } = await scrollToFooterAndBack(page)
  expect(reachedFooter, 'a rolagem chegou ao rodapé').toBe(true)
  expect(backAtTop, 'a rolagem voltou ao topo').toBe(true)

  const { cls, shifts } = await measures(page)
  console.log(`CLS ${cls.toFixed(4)}`)
  expect(cls, `mudanças de layout:\n${shifts.join('\n')}`).toBeLessThanOrEqual(CLS_BUDGET)
})

test('celular lento: INP ≤ 200 ms ao abrir "Filtrar" e marcar uma Linha na gaveta', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openCategory(page)
  // a hidratação termina antes do toque: senão o botão ainda não responde
  await page.waitForLoadState('networkidle', { timeout: 60_000 })

  await page.getByRole('button', { name: 'Filtrar' }).click()
  const drawer = page.getByRole('dialog', { name: 'Filtrar' })
  await expect(drawer).toBeVisible()
  await settle(page)
  const opening = (await measures(page)).inp

  const ogum = drawer.getByRole('checkbox', { name: /^Ogum\b/ })
  await ogum.click()
  await expect(ogum).toBeChecked()
  // a contagem nova da gaveta pintou (o trabalho do filtro, no navegador)
  await expect(drawer.getByRole('button', { name: `Ver ${OGUM.length} produtos` })).toBeVisible()
  await settle(page)

  const { inp, eventEntries } = await measures(page)
  console.log(
    `INP ${inp.toFixed(0)} ms (abrir a gaveta: ${opening.toFixed(0)} ms; ${eventEntries} eventos)`,
  )
  expect(eventEntries, 'a Event Timing registrou as interações').toBeGreaterThan(0)
  expect(inp).toBeLessThanOrEqual(INP_BUDGET_MS)
  // só a gaveta mudou: marcar não navega no celular
  expect(page.url()).toBe(url)
})
