import { expect, test } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'

test('favicon.ico, SVG e apple-icon existem e a página aponta para eles', async ({
  page,
  request,
}) => {
  const ico = await request.get(`${STORE_URL}/favicon.ico`)
  expect(ico.status()).toBe(200)
  expect(ico.headers()['content-type']).toMatch(/icon/)

  await page.goto(`${STORE_URL}/design-system`)
  const icons = await page
    .locator('link[rel="icon"]')
    .evaluateAll((links) => links.map((l) => l.getAttribute('href')?.split('?')[0]))
  expect(icons).toEqual(expect.arrayContaining(['/favicon.ico', '/icon.svg']))

  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  expect(apple?.split('?')[0]).toBe('/apple-icon.png')
  const png = await request.get(`${STORE_URL}/apple-icon.png`)
  expect(png.status()).toBe(200)
  expect(png.headers()['content-type']).toBe('image/png')
})
