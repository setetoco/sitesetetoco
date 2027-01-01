import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogFixtures } from '../helpers/catalogFixtures'
import { refreshDevCache } from '../helpers/devCache'
import { expectHydrated, expectImagesAndFonts } from '../helpers/hydration'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Teste de foto do /design-system: qualquer mudança visual reprova até a
 * referência ser regerada de propósito (`pnpm test:e2e --update-snapshots`).
 * Referências no git: design-system-visual.e2e.spec.ts-snapshots/.
 *
 * O cabeçalho e o rodapé listam as categorias do banco: a referência é tirada
 * sem o catálogo do e2e (tests/helpers/catalogFixtures.ts), que o `webServer`
 * grava antes de subir e o `afterAll` de catalog.e2e.spec.ts apaga. Sozinho ou
 * na rodada inteira, este spec parte do mesmo estado: apaga e regrava o cache.
 */
const url = `${STORE_URL}/design-system`
/** O ano das fotos de referência. O do rodapé muda sozinho, e a foto reprovaria a cada virada. */
const PHOTO_YEAR = '2026'
const stylePath = path.join(import.meta.dirname, 'screenshot.css')

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  await deleteCatalogFixtures(await getPayload({ config }))
  await refreshDevCache(request)
})

async function ready(page: Page) {
  // A barra de avisos do cabeçalho gira a cada 5 s: com movimento reduzido ela nasce parada.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  // O que a foto usa (P-2010), e não a rede parar: a página ligada ao React e todas as
  // fotos terminadas (as lazy carregam já, sem rolar a página com esperas fixas) e as fontes.
  const heading = page.getByRole('heading', { level: 1, name: 'Design system' })
  await expect(heading).toBeVisible()
  await expectHydrated(heading)
  await expectImagesAndFonts(page)
  expect(await page.evaluate(() => document.fonts.status)).toBe('loaded')
  await expect(page.locator('img').filter({ visible: true })).not.toHaveCount(0)
  await page.mouse.move(0, 0) // nenhum hover
  await freezeYear(page)
}

/** Troca o ano do "© {ano}" do rodapé pelo da referência, no pedaço de texto dele. */
async function freezeYear(page: Page) {
  const copyright = page.locator('[data-slot="legal-line"]').getByText(/^© \d{4} /)
  await copyright.evaluate((element, year) => {
    for (const node of element.childNodes) {
      if (node instanceof Text && /^\d{4}$/.test(node.data)) node.data = year
    }
  }, PHOTO_YEAR)
  await expect(copyright).toHaveText(new RegExp(`^© ${PHOTO_YEAR} `))
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 320, height: 800 },
]) {
  test(`foto do /design-system em ${width} px`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height })
    await ready(page)
    // A foto é tirada com `reducedMotion: 'reduce'` (ver `ready`): as variantes
    // `motion-safe:` (ex.: `animate-spin` do botão carregando) não entram na referência.
    await expect(page).toHaveScreenshot(`design-system-${width}.png`, {
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
      stylePath,
      timeout: 30_000,
    })
  })
}
