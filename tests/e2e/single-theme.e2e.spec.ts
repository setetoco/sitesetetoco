import { expect, test, type Page } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated, expectImagesAndFonts } from '../helpers/hydration'

const base = STORE_URL
const pages = ['/', '/shop', '/design-system']

async function capture(page: Page, path: string, colorScheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
  await page.goto(base + path)
  // O que o screenshot usa (P-2010): a página ligada ao React, as fotos e as fontes.
  await expectHydrated(page.locator('main').first())
  await expectImagesAndFonts(page)
  return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' })
}

test.describe('tema único: o modo escuro do sistema não muda nada', () => {
  for (const path of pages) {
    test(`${path} fica igual com o sistema claro ou escuro`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 })
      const light = await capture(page, path, 'light')
      const dark = await capture(page, path, 'dark')
      expect(dark.equals(light)).toBe(true)
    })
  }

  test('nenhuma regra CSS da página depende de prefers-color-scheme: dark', async ({ page }) => {
    await page.goto(base + '/design-system')
    const rules = await page.evaluate(() => {
      const found: string[] = []
      const visit = (list: CSSRuleList) => {
        for (const rule of Array.from(list)) {
          if (
            rule instanceof CSSMediaRule &&
            /prefers-color-scheme:\s*dark/.test(rule.conditionText)
          ) {
            found.push(rule.cssText.slice(0, 120))
          }
          if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules)
        }
      }
      for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules)
      return found
    })
    expect(rules).toEqual([])
  })

  test('dark: vale só dentro de .superficie-escura', async ({ page }) => {
    await page.goto(base + '/design-system')
    const selectors = await page.evaluate(() => {
      const found: string[] = []
      const visit = (list: CSSRuleList) => {
        for (const rule of Array.from(list)) {
          if (rule instanceof CSSStyleRule && /\.dark\\:/.test(rule.selectorText)) {
            found.push(rule.selectorText)
          }
          if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules)
        }
      }
      for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules)
      return found
    })
    for (const selector of selectors) {
      expect(selector).toContain('.superficie-escura')
    }
  })
})
