import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 9: moldura do checkout. Em `/checkout*` o cabeçalho, as
 * etapas e o rodapé são os do checkout (sem menu, busca nem mini-carrinho);
 * `/checkout` leva à Entrega (provisória até a tarefa 13).
 */
const base = 'http://localhost:3000'
const entrega = `${base}/checkout/entrega`
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.describe('moldura do checkout', () => {
  test('/checkout redireciona para a Entrega', async ({ page }) => {
    await page.goto(`${base}/checkout`)
    await expect(page).toHaveURL(entrega)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeAttached()
    await expect(page).toHaveTitle(/^Entrega — Finalizar compra/)
  })

  test('em /checkout/entrega não há menu, busca nem mini-carrinho', async ({ page }) => {
    await page.goto(entrega, { waitUntil: 'networkidle' })
    const banner = page.getByRole('banner')
    await expect(banner).toHaveCount(1)
    await expect(banner.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveAttribute(
      'href',
      '/carrinho',
    )
    await expect(banner.getByText('Pagamento seguro pelo Mercado Pago')).toBeAttached()
    await expect(banner.getByRole('link', { name: 'Loja 7 Toco' })).toHaveAttribute('href', '/')

    await expect(page.getByRole('navigation', { name: 'Categorias' })).toHaveCount(0)
    await expect(page.getByText(/Busque por/)).toHaveCount(0)
    await expect(banner.getByRole('link', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(banner.getByRole('button', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveCount(0)

    // o que continua em toda rota: "Ir para o conteúdo" e o <main id="conteudo">
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toHaveAttribute(
      'href',
      '#conteudo',
    )
    await expect(page.locator('main#conteudo')).toHaveCount(1)
  })

  test('a etapa atual tem aria-current', async ({ page }) => {
    await page.goto(entrega)
    const steps = page.getByRole('navigation', { name: 'Etapas da compra' })
    await expect(steps.locator('[aria-current="step"]')).toHaveText(/Entrega/)
    await expect(steps.locator('[aria-current]')).toHaveCount(1)
    await expect(steps.getByRole('link', { name: /Carrinho/ })).toHaveAttribute('href', '/carrinho')
  })

  test('noindex', async ({ page }) => {
    await page.goto(entrega)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    )
  })

  test('rodapé da loja e do checkout usam a mesma linha legal', async ({ page }) => {
    const legalLine = () =>
      page
        .getByRole('contentinfo')
        .locator('[data-slot="legal-line"]')
        .evaluate((el) => el.textContent)
    await page.goto(`${base}/carrinho`)
    const storeLine = await legalLine()
    expect(storeLine).toMatch(/^© \d{4} Loja 7 Toco/)
    await page.goto(entrega)
    const footer = page.getByRole('contentinfo')
    expect(await legalLine()).toBe(storeLine)
    await expect(footer.getByRole('list', { name: 'Formas de pagamento aceitas' })).toHaveText(
      /Pix\s*Visa\s*Master\s*Elo/,
    )
    await expect(footer.getByText('Boleto')).toHaveCount(0)
  })

  test('fora do checkout a moldura é a da loja', async ({ page }) => {
    await page.goto(`${base}/carrinho`)
    await expect(page.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toHaveCount(0)
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height })
      await page.goto(entrega, { waitUntil: 'networkidle' })
      await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toBeVisible()

      // Página inteira: cabeçalho, etapas, conteúdo e rodapé.
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
      ).toEqual([])

      await page.screenshot({ path: testInfo.outputPath(`checkout-${width}.png`), fullPage: true })
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(entrega, { waitUntil: 'networkidle' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(entrega, { waitUntil: 'networkidle' })
    for (const root of ['header', '#conteudo', 'footer']) {
      expect(await smallTouchTargets(page, root), root).toEqual([])
    }
  })
})
