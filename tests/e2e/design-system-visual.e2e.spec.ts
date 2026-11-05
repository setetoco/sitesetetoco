import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

/**
 * Teste de foto do /design-system: qualquer mudança visual reprova até a
 * referência ser regerada de propósito (`pnpm test:e2e --update-snapshots`).
 * Referências no git: design-system-visual.e2e.spec.ts-snapshots/.
 */
const url = 'http://localhost:3000/design-system'
const stylePath = path.join(import.meta.dirname, 'screenshot.css')

async function ready(page: Page) {
  // A barra de avisos do cabeçalho gira a cada 5 s: com movimento reduzido ela nasce parada.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url, { waitUntil: 'networkidle' })
  // Fotos lazy: rola até o fim para todas carregarem (ou falharem e virarem substituto).
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      window.scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 50))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.fonts.status)).toBe('loaded')
  await expect(page.locator('img').filter({ visible: true })).not.toHaveCount(0)
  await page.mouse.move(0, 0) // nenhum hover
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
