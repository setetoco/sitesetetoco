import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { smallTouchTargets } from '../helpers/touch'

/**
 * /checkout provisória (etapa 5): sem tela de pagamento até a etapa 11, mas já
 * em pt-BR, acessível e sem rolagem lateral. Os e2e do checkout de verdade voltam na 11.
 */
const url = 'http://localhost:3000/checkout'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.describe('/checkout provisória', () => {
  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height })
      await page.goto(url, { waitUntil: 'networkidle' })
      await expect(page.getByRole('heading', { level: 1, name: 'Finalizar compra' })).toBeAttached()
      await expect(page.getByText('A finalização da compra ainda está em construção')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Voltar para a loja' })).toHaveAttribute(
        'href',
        '/shop',
      )

      // Só o conteúdo: header e rodapé ainda são do template (refeitos na etapa 6).
      const results = await new AxeBuilder({ page })
        .include('#conteudo')
        .withTags(WCAG_TAGS)
        .analyze()
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
      ).toEqual([])

      await page.screenshot({ path: testInfo.outputPath(`checkout-${width}.png`), fullPage: true })
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle' })
    expect(await smallTouchTargets(page)).toEqual([])
  })
})
