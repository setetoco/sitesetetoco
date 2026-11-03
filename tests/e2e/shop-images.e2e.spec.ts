import { expect, test } from '@playwright/test'

test('shop product images load', async ({ page }) => {
  await page.goto('http://localhost:3000/shop')

  const images = page.locator('main img')
  await expect(images.first()).toBeVisible()

  const count = await images.count()
  expect(count).toBeGreaterThan(0)

  for (let i = 0; i < count; i++) {
    const image = images.nth(i)
    await image.scrollIntoViewIfNeeded()
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true)
  }
})
