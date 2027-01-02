import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { login } from '../helpers/login'
import { STORE_URL } from '../helpers/storeUrl'

// A 1ª tentativa que falha guarda a gravação: a repetição de um teste instável passa, e a falha
// some sem prova (P-2506). No topo: a gravação vale para o processo inteiro.
test.use({ trace: 'retain-on-first-failure' })

const adminUser = {
  email: 'e2e-locale-admin@example.com',
  password: 'e2e-locale-admin',
}

const deleteAdminUser = async () => {
  const payload = await getPayload({ config })
  await payload.delete({ collection: 'users', where: { email: { equals: adminUser.email } } })
}

test.describe('painel em pt-BR', () => {
  let page: Page

  test.beforeAll(async ({ browser }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
    test.setTimeout(90_000)
    await deleteAdminUser()
    const payload = await getPayload({ config })
    await payload.create({ collection: 'users', data: { ...adminUser, roles: ['admin'] } })
    // The products list needs at least one row; don't rely on data left by other tests.
    await payload.create({
      collection: 'products',
      data: { title: 'Produto de teste (locale)', slug: 'produto-teste-locale', _status: 'draft' },
      // fora do Next (processo do Playwright), revalidar lança erro
      context: { disableRevalidate: true },
    })

    page = await browser.newPage()
    await login({ page, user: adminUser })
  })

  test.afterAll(async () => {
    const payload = await getPayload({ config })
    await payload.delete({
      collection: 'products',
      where: { slug: { equals: 'produto-teste-locale' } },
      context: { disableRevalidate: true },
    })
    await deleteAdminUser()
  })

  test('lista de produtos sem chave de tradução faltando', async () => {
    await page.goto(`${STORE_URL}/admin/collections/products`)
    await expect(page.locator('table tbody tr').first()).toBeVisible()

    await expect(page.locator('table')).not.toContainText('general:')
  })

  test('datas no formato brasileiro', async () => {
    await page.goto(`${STORE_URL}/admin/collections/products`)
    await page.locator('table tbody tr a').first().click()
    await page.waitForURL(/\/admin\/collections\/products\/\d+/)

    const sidebar = page.locator('.doc-controls__meta')
    await expect(sidebar).toContainText(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/)
    await expect(sidebar).not.toContainText(/º|AM|PM/)
  })
})
