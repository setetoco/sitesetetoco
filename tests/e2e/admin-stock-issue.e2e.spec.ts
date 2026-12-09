import { expect, test } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { login } from '../helpers/login'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Pedido pago sem estoque (marcado pelo webhook): o admin mostra o alerta no topo
 * do pedido e a coluna na lista. Pedido normal: nenhum alerta. Transação pendente
 * do Mercado Pago: aparece na lista com status e ID do pagamento.
 */
const startedAt = new Date()
const ids = {} as { issue: number; normal: number }
const PAYMENT_ID = `9${Date.now()}`

test.beforeAll(async () => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(90_000)
  await seedTestUser()
  const payload = await getPayload({ config })
  const base = {
    amount: 5000,
    currency: 'BRL',
    customerEmail: 'cliente@exemplo.com.br',
    status: 'processing',
  } as const
  ids.issue = (
    await payload.create({
      collection: 'orders',
      data: { ...base, stockIssue: 'sem estoque — reembolsar' },
    })
  ).id
  ids.normal = (await payload.create({ collection: 'orders', data: base })).id
  await payload.create({
    collection: 'transactions',
    data: {
      ...base,
      status: 'pending',
      paymentMethod: 'mercadopago',
      mercadopago: { paymentId: PAYMENT_ID },
    },
  })
})

test.afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
  await cleanupTestUser()
})

test('pedido pago sem estoque mostra o alerta; o normal, não', async ({ page }) => {
  await login({ page, user: testUser })

  await page.goto(`${STORE_URL}/admin/collections/orders/${ids.issue}`)
  await expect(page.getByText(/Atenção: sem estoque — reembolsar\. O cliente pagou/)).toBeVisible()

  await page.goto(`${STORE_URL}/admin/collections/orders/${ids.normal}`)
  await expect(page.locator('form')).toBeVisible()
  await expect(page.getByText(/Atenção: sem estoque/)).toHaveCount(0)

  await page.goto(`${STORE_URL}/admin/collections/orders`)
  await expect(page.getByRole('cell', { name: 'sem estoque — reembolsar' })).toBeVisible()
})

test('transação pendente do Mercado Pago aparece na lista com status e ID do pagamento', async ({
  page,
}) => {
  await login({ page, user: testUser })
  await page.goto(`${STORE_URL}/admin/collections/transactions`)
  await expect(page.getByRole('columnheader', { name: /ID do pagamento/ })).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: PAYMENT_ID })
  await expect(row).toHaveCount(1)
  await expect(row.getByRole('cell', { name: 'Pendente' })).toBeVisible()
})
