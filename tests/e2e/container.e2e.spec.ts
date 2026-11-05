import { expect, test } from '@playwright/test'

// A home usa a largura `max-w-loja` nos blocos (sem `.container`): mede na /shop.
const url = 'http://localhost:3000/shop'

test('.container nunca passa de 1240px (container-loja) e fica centralizado', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto(url)
  const boxes = await page.locator('.container').evaluateAll((els) =>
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

test('.container ocupa a largura toda no celular', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto(url)
  const widths = await page
    .locator('.container')
    .evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().width)).filter((w) => w > 0),
    )
  expect(widths.length).toBeGreaterThan(0)
  for (const width of widths) {
    expect(width).toBe(375)
  }
})
