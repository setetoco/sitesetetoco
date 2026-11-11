import path from 'path'
import { test, expect, Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { login } from '../helpers/login'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { seedTestUser, cleanupTestUser, testUser } from '../helpers/seedUser'

test.describe('Admin Panel', () => {
  let page: Page
  const startedAt = new Date()

  test.beforeAll(async ({ browser }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
    test.setTimeout(90_000)
    await seedTestUser()

    const context = await browser.newContext()
    page = await context.newPage()

    await login({ page, user: testUser })
  })

  test.afterAll(async () => {
    // A tela "criar produto" (autosave) deixa um rascunho; nada deste arquivo fica no banco.
    await deleteDocsCreatedSince(startedAt)
    await cleanupTestUser()
  })

  test('can navigate to dashboard', async () => {
    await page.goto('http://localhost:3000/admin')
    await expect(page).toHaveURL('http://localhost:3000/admin')
    const dashboardArtifact = page.locator('span[title="Painel de Controle"]').first()
    await expect(dashboardArtifact).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Bem-vindo ao painel da loja' })).toBeVisible()
  })

  test('can navigate to list view', async () => {
    await page.goto('http://localhost:3000/admin/collections/users')
    await expect(page).toHaveURL('http://localhost:3000/admin/collections/users')
    const listViewArtifact = page.locator('h1', { hasText: 'Usuários' }).first()
    await expect(listViewArtifact).toBeVisible()
  })

  test('can navigate to edit view', async () => {
    await page.goto('http://localhost:3000/admin/collections/users/create')
    await expect(page).toHaveURL(/\/admin\/collections\/users\/[a-zA-Z0-9-_]+/)
    const editViewArtifact = page.locator('input[name="email"]')
    await expect(editViewArtifact).toBeVisible()
  })

  test('shows the catalog lists in Portuguese', async () => {
    for (const [slug, heading] of [
      ['categories', 'Categorias'],
      ['orixas', 'Orixás'],
      ['purposes', 'Finalidades'],
      ['materials', 'Materiais'],
    ]) {
      await page.goto(`http://localhost:3000/admin/collections/${slug}`)
      await expect(page.locator('h1', { hasText: heading }).first()).toBeVisible()
    }
  })

  test('product form has shipping fields and catalog relations', async () => {
    await page.goto('http://localhost:3000/admin/collections/products/create')
    for (const name of ['orixas', 'purposes', 'materials']) {
      await expect(page.locator(`#field-${name}`)).toBeVisible()
    }
    await page.getByRole('button', { name: 'Detalhes do produto' }).click()
    for (const name of ['sku', 'weight', 'height', 'width', 'length']) {
      await expect(page.locator(`input[name="${name}"]`)).toBeVisible()
    }
  })
})

test.describe('Admin media upload', () => {
  test('uploads an image to the Cloudinary test folder', async ({ page }) => {
    await seedTestUser()
    await login({ page, user: testUser })

    await page.goto('http://localhost:3000/admin/collections/media/create')
    await page
      .locator('input[type="file"]')
      .setInputFiles(path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp'))
    await page.locator('input[name="alt"]').fill('Upload pelo admin')
    await page.locator('#action-save').click()
    await expect(page.getByText(/criado com sucesso/)).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/collections\/media\/\d+/)

    const id = page.url().split('/').pop()!
    const payload = await getPayload({ config })
    try {
      const media = await payload.findByID({ collection: 'media', id })
      expect(media.cloudinaryPublicId).toMatch(/^test\//)
      expect(media.url).toMatch(/^https:\/\/res\.cloudinary\.com\//)
    } finally {
      // Removes the upload from the database and from Cloudinary.
      // fora do Next (processo do Playwright), revalidar lança erro
      await payload.delete({ collection: 'media', id, context: { disableRevalidate: true } })
      await cleanupTestUser()
    }
  })
})
