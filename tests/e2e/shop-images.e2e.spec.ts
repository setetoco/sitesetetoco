import path from 'path'
import { expect, test } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache } from '../helpers/devCache'
import { shippingData } from '../helpers/shippingData'
import { STORE_URL } from '../helpers/storeUrl'

const startedAt = new Date()

/**
 * P-2008: o envio da foto ao Cloudinary (internet) já passou do tempo uma vez. Cada
 * tentativa tem prazo próprio e há uma 2ª, com o erro de cada uma na mensagem final; a
 * linha que sobrar de uma tentativa que falhou sai no `afterAll` (`deleteDocsCreatedSince`).
 * A tentativa que passou do prazo não é cancelada: se ela só terminar depois do `afterAll`,
 * a linha e a foto dela ficam no banco de teste e na pasta de teste do Cloudinary.
 */
const UPLOAD_ATTEMPTS = 2
const UPLOAD_BUDGET_MS = 60_000

async function uploadWithRetry<T>(upload: () => Promise<T>): Promise<T> {
  const errors: string[] = []
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt++) {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`passou de ${UPLOAD_BUDGET_MS / 1000} s`)),
        UPLOAD_BUDGET_MS,
      )
    })
    try {
      return await Promise.race([upload(), timeout])
    } catch (error) {
      errors.push(`tentativa ${attempt}: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`Envio da foto de teste ao Cloudinary falhou. ${errors.join('; ')}`)
}

test.describe('fotos da loja', () => {
  test.beforeAll(async ({ request }) => {
    // 1ª chamada ao Payload neste processo (sobe o schema) e até 2 envios ao Cloudinary.
    test.setTimeout(UPLOAD_ATTEMPTS * UPLOAD_BUDGET_MS + 30_000)
    const payload = await getPayload({ config })
    const media = await uploadWithRetry(() =>
      payload.create({
        collection: 'media',
        data: { alt: 'Imagem de teste' },
        filePath: path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp'),
        // o plugin de armazenamento grava a URL com um update logo após criar, e
        // o update da foto revalida: fora do Next (processo do Playwright) isso lança erro
        context: { disableRevalidate: true },
      }),
    )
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
