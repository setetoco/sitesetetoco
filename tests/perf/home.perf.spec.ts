import { expect, test, type Page } from '@playwright/test'

import { findLeftovers } from '../../scripts/launch/leftovers'
import { REAL_ANNOUNCEMENT } from '../helpers/realAnnouncement'
import {
  CLS_BUDGET,
  INP_BUDGET_MS,
  LCP_BUDGET_MS,
  measures,
  openSlowPhone,
  scrollToFooterAndBack,
  settle,
} from '../helpers/slowPhone'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'

/**
 * Home no build de produção (`pnpm test:perf`, playwright.perf.config.ts), com a
 * home do protótipo gravada no banco de teste antes do build. A home é medida
 * com a vitrine "Destaques" cheia pelas fixtures do catálogo
 * (tests/helpers/catalogFixtures.ts) e com a categoria do e2e a mais no menu.
 * Metas (spec "Qualidade medida"): LCP ≤ 2500 ms, CLS ≤ 0,1 e INP ≤ 200 ms no
 * celular, com CPU 4× mais lenta e rede "Fast 3G". E nada de exemplo no ar.
 */
const url = `${STORE_URL}/`

/** Ids fixos dos blocos só de exemplo (src/blocks/home/*): em produção, nenhum. */
const EXAMPLE_ONLY_SECTIONS = ['ofertas', 'prova-social', 'blog', 'newsletter']

/** Celular lento na home de verdade. */
async function openHome(page: Page) {
  await openSlowPhone(page, url)
  await expectRealHome(page)
}

/** A home de verdade está na tela (sem isso, "rápida" e "sem exemplo" não provam nada). */
async function expectRealHome(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // heroOrixas, categoryIcons e purposeCards, pelos nomes acessíveis das seções
  await expect(page.getByRole('region', { name: 'Destaque da loja' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Categorias populares' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Compre por finalidade' })).toBeVisible()
}

test.beforeAll(async ({ request }) => {
  // Servidor recém-ligado: a 1ª resposta abre a conexão com o banco. No ar, ele já está de pé.
  expect((await request.get(url)).ok()).toBe(true)
})

test('produção: home real e nenhum conteúdo de exemplo', async ({ page, request }) => {
  await page.goto(url)
  await expectRealHome(page)
  // as ausências abaixo valem também para o que só aparece depois de o React ligar a página
  await expectHydrated(page.getByRole('heading', { level: 1 }))
  // o cabeçalho que o build leu é o recém-gravado (com os exemplos do seed), não um cache velho
  await expect(page.getByRole('region', { name: 'Avisos da loja' })).toContainText(
    REAL_ANNOUNCEMENT,
  )
  await expect(page.locator('[data-slot="example-seal"]')).toHaveCount(0)
  await expect(page.getByText('EXEMPLO', { exact: true })).toHaveCount(0)
  for (const id of EXAMPLE_ONLY_SECTIONS) {
    await expect(page.locator(`[id="${id}"]`), `#${id}`).toHaveCount(0)
  }

  // o HTML que o servidor manda (inclui metadados e os dados do React, não só o visível)
  const response = await request.get(url)
  expect(response.ok()).toBe(true)
  const html = await response.text()
  expect(html).toContain(REAL_ANNOUNCEMENT)
  expect(findLeftovers(html, 'home')).toEqual([])
})

test('celular lento: LCP ≤ 2500 ms e CLS ≤ 0,1 rolando até o rodapé e voltando', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openHome(page)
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

test('celular lento: INP ≤ 200 ms no "Pausar" do hero e ao abrir o menu', async ({ page }) => {
  test.setTimeout(120_000)
  await openHome(page)
  // a hidratação termina antes do clique (senão o botão não responde) e o INP é medido com a
  // rede parada, sem foto chegando no meio: aqui o `networkidle` é de propósito (P-2010)
  await page.waitForLoadState('networkidle', { timeout: 60_000 })

  const hero = page.getByRole('region', { name: 'Orixás' })
  await hero.getByRole('button', { name: 'Pausar' }).click()
  await expect(hero.getByRole('button', { name: 'Reproduzir' })).toBeVisible()
  await settle(page)

  await page.getByRole('button', { name: 'Abrir menu' }).click()
  await expect(page.getByRole('dialog', { name: 'Menu de navegação' })).toBeVisible()
  await settle(page)

  const { inp, eventEntries } = await measures(page)
  console.log(`INP ${inp.toFixed(0)} ms (${eventEntries} eventos)`)
  expect(eventEntries, 'a Event Timing registrou as interações').toBeGreaterThan(0)
  expect(inp).toBeLessThanOrEqual(INP_BUDGET_MS)
})
