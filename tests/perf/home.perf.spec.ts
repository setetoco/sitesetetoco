import { expect, test, type Page } from '@playwright/test'

import { findLeftovers } from '../../scripts/launch/leftovers'
import { REAL_ANNOUNCEMENT } from '../helpers/realAnnouncement'

/**
 * Home no build de produção (`pnpm test:perf`, playwright.perf.config.ts), com a
 * home do protótipo gravada no banco de teste antes do build.
 * Metas (spec "Qualidade medida"): LCP ≤ 2500 ms, CLS ≤ 0,1 e INP ≤ 200 ms no
 * celular, com CPU 4× mais lenta e rede "Fast 3G". E nada de exemplo no ar.
 */
const url = 'http://localhost:3000/'

const LCP_BUDGET_MS = 2500
const CLS_BUDGET = 0.1
const INP_BUDGET_MS = 200

/** CPU 4× mais lenta: o celular médio do Lighthouse. */
const CPU_SLOWDOWN = 4
/** "Fast 3G" do DevTools (PredefinedNetworkConditions do Puppeteer), em bytes/s e ms. */
const FAST_3G = {
  offline: false,
  downloadThroughput: ((1.6 * 1000 * 1000) / 8) * 0.9,
  uploadThroughput: ((750 * 1000) / 8) * 0.9,
  latency: 150 * 3.75,
}

/** Ids fixos dos blocos só de exemplo (src/blocks/home/*): em produção, nenhum. */
const EXAMPLE_ONLY_SECTIONS = ['ofertas', 'prova-social', 'blog', 'newsletter']

type Measures = {
  lcp: number
  lcpElement: string
  cls: number
  shifts: string[]
  inp: number
  eventEntries: number
}

declare global {
  interface Window {
    __perf: Measures
  }
}

/**
 * Observadores instalados antes de qualquer script da página (e com `buffered`,
 * que também entrega o que veio antes). CLS aqui é a soma de todas as mudanças
 * sem toque recente: nunca menor que o CLS oficial (a maior janela de sessão).
 * INP: maior duração de evento com `interactionId` (a partir de 16 ms, o mínimo
 * da Event Timing; abaixo disso nem é registrado).
 */
function installObservers() {
  window.__perf = { lcp: 0, lcpElement: '', cls: 0, shifts: [], inp: 0, eventEntries: 0 }
  const describe = (node: Node | null | undefined) =>
    node instanceof Element
      ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}.${String(node.className).slice(0, 60)}`
      : String(node?.nodeName)

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceEntry[] & { element?: Element | null }[]) {
      window.__perf.lcp = entry.startTime
      window.__perf.lcpElement = describe(entry.element)
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true })

  type Shift = PerformanceEntry & {
    value: number
    hadRecentInput: boolean
    sources?: { node?: Node | null }[]
  }
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as Shift[]) {
      if (entry.hadRecentInput) continue
      window.__perf.cls += entry.value
      window.__perf.shifts.push(
        `${entry.value.toFixed(4)} ${(entry.sources ?? []).map((s) => describe(s.node)).join(' | ')}`,
      )
    }
  }).observe({ type: 'layout-shift', buffered: true })

  type EventEntry = PerformanceEntry & { interactionId?: number }
  const onEvents = (list: PerformanceObserverEntryList) => {
    for (const entry of list.getEntries() as EventEntry[]) {
      if (!entry.interactionId) continue
      window.__perf.eventEntries++
      window.__perf.inp = Math.max(window.__perf.inp, entry.duration)
    }
  }
  new PerformanceObserver(onEvents).observe({
    type: 'event',
    buffered: true,
    durationThreshold: 16,
  } as PerformanceObserverInit)
  // a 1ª interação sempre vem aqui, mesmo abaixo de 16 ms: prova que a medida funciona
  new PerformanceObserver(onEvents).observe({ type: 'first-input', buffered: true })
}

/** Celular lento: CPU 4× e "Fast 3G" por CDP (Chromium), sem cache (aba nova). */
async function openSlowPhone(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', FAST_3G)
  await page.addInitScript(installObservers)
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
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

/** Espera a página entregar ao observador o que já pintou (duas pinturas e um respiro). */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300))),
      ),
  )
}

const measures = (page: Page) => page.evaluate(() => window.__perf)

test.beforeAll(async ({ request }) => {
  // Servidor recém-ligado: a 1ª resposta abre a conexão com o banco. No ar, ele já está de pé.
  expect((await request.get(url)).ok()).toBe(true)
})

test('produção: home real e nenhum conteúdo de exemplo', async ({ page, request }) => {
  await page.goto(url, { waitUntil: 'networkidle' })
  await expectRealHome(page)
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
  await openSlowPhone(page)
  await settle(page)
  // LCP antes de rolar: a rolagem encerra a medida
  const { lcp, lcpElement } = await measures(page)
  console.log(`LCP ${lcp.toFixed(0)} ms (${lcpElement})`)
  expect(lcp, `LCP em ${lcpElement}`).toBeGreaterThan(0)
  // soft: com o LCP estourado, o CLS ainda é medido e aparece no relatório
  expect.soft(lcp, `LCP em ${lcpElement}`).toBeLessThanOrEqual(LCP_BUDGET_MS)

  for (let i = 0; i < 40 && !(await inView(page, 'footer')); i++) {
    await page.evaluate(() => window.scrollBy(0, window.innerHeight * 0.8))
    await settle(page)
  }
  expect(await inView(page, 'footer'), 'a rolagem chegou ao rodapé').toBe(true)
  for (let i = 0; i < 40 && (await page.evaluate(() => window.scrollY)) > 0; i++) {
    await page.evaluate(() => window.scrollBy(0, -window.innerHeight * 0.8))
    await settle(page)
  }
  expect(await page.evaluate(() => window.scrollY), 'a rolagem voltou ao topo').toBe(0)

  const { cls, shifts } = await measures(page)
  console.log(`CLS ${cls.toFixed(4)}`)
  expect(cls, `mudanças de layout:\n${shifts.join('\n')}`).toBeLessThanOrEqual(CLS_BUDGET)
})

test('celular lento: INP ≤ 200 ms no "Pausar" do hero e ao abrir o menu', async ({ page }) => {
  test.setTimeout(120_000)
  await openSlowPhone(page)
  // a hidratação termina antes do clique: senão o botão ainda não responde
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

/** O elemento aparece na janela do celular (nem que seja em parte). */
function inView(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    return !!r && r.top < window.innerHeight && r.bottom > 0
  }, selector)
}
