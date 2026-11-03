import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const url = 'http://localhost:3000/design-system'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.describe('/design-system', () => {
  test('axe sem violações (WCAG 2.2 AA)', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(url)
    await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible()

    // Só o conteúdo da página: header e rodapé ainda são do template e serão
    // refeitos na etapa 6 (violações registradas em docs/design-audit.md).
    const results = await new AxeBuilder({ page }).include('#conteudo').withTags(WCAG_TAGS).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([])

    await page.screenshot({ path: testInfo.outputPath('design-system-desktop.png'), fullPage: true })
  })

  test('reflow em 320 px sem rolagem lateral', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url)
    await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible()

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(scrollWidth).toBeLessThanOrEqual(320)

    await page.screenshot({ path: testInfo.outputPath('design-system-320.png'), fullPage: true })
  })

  test('link "Ir para o conteúdo" é o primeiro Tab e leva ao <main>', async ({ page }) => {
    await page.goto(url)
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Ir para o conteúdo' })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('main#conteudo')).toBeFocused()
  })
})
