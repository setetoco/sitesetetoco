import { expect, test } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'

// O /login usa `.container`; a home usa `max-w-loja` nos blocos, no cabeçalho e no
// rodapé (sem `.container`). Os dois têm a mesma largura (--container-loja = 1240px).
const pages = [
  { label: '.container no /login', url: `${STORE_URL}/login`, selector: '.container' },
  { label: 'max-w-loja na home', url: `${STORE_URL}/`, selector: '.max-w-loja' },
]

for (const { label, url, selector } of pages) {
  test(`${label} nunca passa de 1240px (container-loja) e fica centralizado`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto(url)
    const boxes = await page.locator(selector).evaluateAll((els) =>
      els
        .map((el) => {
          const r = el.getBoundingClientRect()
          return { width: Math.round(r.width), left: Math.round(r.left) }
        })
        .filter((c) => c.width > 0),
    )
    expect(boxes.length).toBeGreaterThan(0)
    for (const box of boxes) {
      expect(box).toEqual({ width: 1240, left: 180 })
    }
  })

  test(`${label} ocupa a largura toda no celular`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(url)
    const widths = await page
      .locator(selector)
      .evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().width)).filter((w) => w > 0),
      )
    expect(widths.length).toBeGreaterThan(0)
    for (const width of widths) {
      expect(width).toBe(375)
    }
  })
}
