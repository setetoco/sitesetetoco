import path from 'path'
import { expect, test } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache } from '../helpers/devCache'
import { shippingData } from '../helpers/shippingData'
import { STORE_URL } from '../helpers/storeUrl'

const startedAt = new Date()

test.describe('fotos da loja', () => {
  test.beforeAll(async ({ request }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
    test.setTimeout(90_000)
    const payload = await getPayload({ config })
    const media = await payload.create({
      collection: 'media',
      data: { alt: 'Imagem de teste' },
      filePath: path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp'),
      // o plugin de armazenamento grava a URL com um update logo após criar, e
      // o update da foto revalida: fora do Next (processo do Playwright) isso lança erro
      context: { disableRevalidate: true },
    })
    await payload.create({
      collection: 'products',
      data: {
        title: 'Produto com imagem',
        slug: 'produto-com-imagem',
        ...shippingData(),
        _status: 'published',
        gallery: [{ image: media.id }],
        inventory: 10,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
      // fora do Next (processo do Playwright), revalidar lança erro
      context: { disableRevalidate: true },
    })
    // Sem revalidar, o catálogo cacheado da /shop não sabe do produto: regrava o cache.
    await refreshDevCache(request)
  })

  // Removes the product and its image (also from Cloudinary); the cached catalog is
  // refreshed without them so later specs do not see a product whose image is gone.
  test.afterAll(async ({ request }) => {
    await deleteDocsCreatedSince(startedAt)
    await refreshDevCache(request)
  })

  test('as fotos dos produtos carregam na vitrine', async ({ page }) => {
    await page.goto(`${STORE_URL}/shop`)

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

  test('as fotos vêm do Cloudinary em formato e qualidade automáticos, sem analytics', async ({
    page,
  }) => {
    await page.goto(`${STORE_URL}/shop`)

    // No card (ProductCard) a foto fica fora do link: o link é o do nome, esticado sobre o card.
    const card = page.locator('main article', {
      has: page.locator('a[href="/produto/produto-com-imagem"]'),
    })
    const image = card.locator('img').first()
    await expect(image).toBeVisible()

    const src = (await image.getAttribute('src')) ?? ''
    expect(src).toMatch(
      new RegExp(
        `^https://res\\.cloudinary\\.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/`,
      ),
    )
    expect(src).toContain('f_auto')
    expect(src).toContain('q_auto')
    expect(src).toContain('/test/')
    // No usage-analytics parameter in the URL.
    expect(src).not.toContain('_a=')
  })
})
