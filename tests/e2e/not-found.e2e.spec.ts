import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { findLeftovers } from '../../scripts/launch/leftovers'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Endereço que não casa com rota nenhuma (vários segmentos: nem o `[slug]` da
 * loja nem o painel) cai no 404 global da loja (src/app/global-not-found.tsx),
 * em pt-BR, e não no 404 padrão do Next em inglês.
 */
const base = STORE_URL
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

for (const path of ['/a/b/c', '/shop/x/y']) {
  test(`${path}: 404 com a página da loja em pt-BR`, async ({ page, request }) => {
    const response = await request.get(`${base}${path}`)
    expect(response.status()).toBe(404)
    // HTML inteiro (metadados e dados do React): nada do exemplo nem texto em inglês
    expect(findLeftovers(await response.text(), path)).toEqual([])

    await page.goto(`${base}${path}`)
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toHaveCount(1)
    await expect(h1).toHaveText('Página não encontrada')
    await expect(page.getByRole('link', { name: 'Voltar para a página inicial' })).toHaveAttribute(
      'href',
      '/',
    )
  })
}

for (const path of ['/nao-existe-esta-pagina', '/produto/nao-existe', '/categoria/nao-existe']) {
  test(`${path}: 404 e a aba diz "Página não encontrada | Loja 7 Toco"`, async ({ page }) => {
    const response = await page.goto(`${base}${path}`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
    await expect(page).toHaveTitle('Página não encontrada | Loja 7 Toco')
  })
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 320, height: 800 },
]) {
  test(`404 global: axe, toque de 44 px e sem rolagem lateral (${viewport.width} px)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.goto(`${base}/a/b/c`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])
    expect(await smallTouchTargets(page, 'body')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    )
  })
}
