import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { login } from '../helpers/login'

const adminUser = {
  email: 'e2e-locale-admin@example.com',
  password: 'e2e-locale-admin',
}

const deleteAdminUser = async () => {
  const payload = await getPayload({ config })
  await payload.delete({ collection: 'users', where: { email: { equals: adminUser.email } } })
}

test.describe('Admin locale', () => {
  let page: Page

  test.beforeAll(async ({ browser }) => {
    await deleteAdminUser()
    const payload = await getPayload({ config })
    await payload.create({ collection: 'users', data: { ...adminUser, roles: ['admin'] } })
    // The products list needs at least one row; don't rely on data left by other tests.
    await payload.create({
      collection: 'products',
      data: { title: 'Produto de teste (locale)', slug: 'produto-teste-locale', _status: 'draft' },
    })

    page = await browser.newPage()
    await login({ page, user: adminUser })
  })

  test.afterAll(async () => {
    const payload = await getPayload({ config })
    await payload.delete({
      collection: 'products',
      where: { slug: { equals: 'produto-teste-locale' } },
    })
    await deleteAdminUser()
  })

  test('products list shows no missing translation keys', async () => {
    await page.goto('http://localhost:3000/admin/collections/products')
    await expect(page.locator('table tbody tr').first()).toBeVisible()

    await expect(page.locator('table')).not.toContainText('general:')
  })

  test('dates use the Brazilian format', async () => {
    await page.goto('http://localhost:3000/admin/collections/products')
    await page.locator('table tbody tr a').first().click()
    await page.waitForURL(/\/admin\/collections\/products\/\d+/)

    const sidebar = page.locator('.doc-controls__meta')
    await expect(sidebar).toContainText(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/)
    await expect(sidebar).not.toContainText(/º|AM|PM/)
  })
})
