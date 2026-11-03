import { expect, test } from '@playwright/test'

test('favicon.ico existe e a página aponta para ele e para o SVG', async ({ page, request }) => {
  const ico = await request.get('http://localhost:3000/favicon.ico')
  expect(ico.status()).toBe(200)
  expect(ico.headers()['content-type']).toMatch(/icon/)

  await page.goto('http://localhost:3000/design-system')
  const icons = await page
    .locator('link[rel="icon"]')
    .evaluateAll((links) => links.map((l) => l.getAttribute('href')?.split('?')[0]))
  expect(icons).toEqual(expect.arrayContaining(['/favicon.ico', '/icon.svg']))
})
