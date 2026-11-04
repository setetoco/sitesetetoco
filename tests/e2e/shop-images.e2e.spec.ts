import path from 'path'
import { expect, test } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

const startedAt = new Date()

test.describe('fotos da loja', () => {
  test.beforeAll(async () => {
    // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
    test.setTimeout(90_000)
    const payload = await getPayload({ config })
    const media = await payload.create({
      collection: 'media',
      data: { alt: 'Imagem de teste' },
      filePath: path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp'),
    })
    await payload.create({
      collection: 'products',
      data: {
        title: 'Produto com imagem',
        slug: 'produto-com-imagem',
        _status: 'published',
        layout: [],
        gallery: [{ image: media.id }],
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
      // fora do Next (processo do Playwright), revalidar lança erro
      context: { disableRevalidate: true },
    })
  })

  // Removes the product and its image (also from Cloudinary).
  test.afterAll(() => deleteDocsCreatedSince(startedAt))

  test('as fotos dos produtos carregam na vitrine', async ({ page }) => {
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

  test('as fotos vêm do Cloudinary em formato e qualidade automáticos, sem analytics', async ({ page }) => {
    await page.goto('http://localhost:3000/shop')

    const image = page.locator('a[href="/products/produto-com-imagem"] img').first()
    await expect(image).toBeVisible()

    const src = (await image.getAttribute('src')) ?? ''
    expect(src).toMatch(
      new RegExp(`^https://res\\.cloudinary\\.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/`),
    )
    expect(src).toContain('f_auto')
    expect(src).toContain('q_auto')
    expect(src).toContain('/test/')
    // No usage-analytics parameter in the URL.
    expect(src).not.toContain('_a=')
  })
})
