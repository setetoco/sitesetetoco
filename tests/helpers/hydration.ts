import { expect, type Locator, type Page } from '@playwright/test'

/**
 * O React já ligou os eventos neste elemento (hidratação), sem esperar a rede parar
 * (`networkidle` não garante a hidratação e o Playwright o desaconselha: P-2010).
 * Sem prazo próprio: vale o do teste. Hidratar leva menos de 0,5 s (medido em 42
 * aberturas); o que passa disso é o `next dev` compilando ou recarregando a página, e
 * o `toPass` também repete se o elemento sumir num recarregamento.
 */
export async function expectHydrated(target: Locator) {
  await expect(async () => {
    expect(
      await target.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps'))),
    ).toBe(true)
  }).toPass()
}

/**
 * Para screenshot e medida de layout: as fontes carregadas e cada foto terminada (carregou
 * ou falhou e virou o substituto), inclusive as `loading="lazy"`, que passam a carregar já.
 * Espera o que o teste usa, e não a rede inteira parar (P-2010).
 */
export async function expectImagesAndFonts(page: Page) {
  await page.evaluate(() => {
    for (const img of Array.from(document.images)) if (img.loading === 'lazy') img.loading = 'eager'
  })
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() => page.evaluate(() => Array.from(document.images).every((img) => img.complete)))
    .toBe(true)
}
