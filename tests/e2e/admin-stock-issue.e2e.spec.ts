import { expect, test } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { checkoutData, storedCheckoutData } from '../helpers/checkoutData'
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
const ids = {} as { issue: number; normal: number; attempt: number; customer: number }
const PAYMENT_ID = `9${Date.now()}`
const CUSTOMER_NAME = checkoutData().contact.name
/** O nome da conta é outro: o teste prova que a coluna lê o do pedido, e não o da conta. */
const ACCOUNT_NAME = 'Conta Sem Pressa'
let orderCode = ''

test.beforeAll(async () => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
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
  ids.normal = (
    await payload.create({ collection: 'orders', data: { ...base, ...storedCheckoutData() } })
  ).id
  ids.customer = (
    await payload.create({
      collection: 'users',
      data: {
        email: `lista-pedidos-${Date.now()}@exemplo.com.br`,
        password: 'senha-de-teste-123',
        name: ACCOUNT_NAME,
        roles: ['customer'],
      },
    })
  ).id
  // Como a loja grava o pedido (src/payments/mercadopago/settle.ts): a cliente, sem o `customerEmail`.
  const withCustomer = await payload.create({
    collection: 'orders',
    data: {
      amount: base.amount,
      currency: base.currency,
      status: base.status,
      customer: ids.customer,
      ...storedCheckoutData(),
    },
  })
  orderCode = withCustomer.code ?? ''
  ids.attempt = (
    await payload.create({
      collection: 'transactions',
      data: {
        ...base,
        status: 'pending',
        paymentMethod: 'mercadopago',
        mercadopago: { paymentId: PAYMENT_ID },
      },
    })
  ).id
})

test.afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
  await cleanupTestUser()
})

test('pedido pago sem estoque mostra o alerta; o normal, não', async ({ page }) => {
  await login({ page, user: testUser })

  await page.goto(`${STORE_URL}/admin/collections/orders/${ids.issue}`)
  await expect(page.getByText(/Atenção: sem estoque — reembolsar\. A cliente pagou/)).toBeVisible()

  await page.goto(`${STORE_URL}/admin/collections/orders/${ids.normal}`)
  await expect(page.locator('form')).toBeVisible()
  await expect(page.getByText(/Atenção: sem estoque/)).toHaveCount(0)

  await page.goto(`${STORE_URL}/admin/collections/orders`)
  await expect(page.getByRole('cell', { name: 'sem estoque — reembolsar' })).toBeVisible()
})

// D-0100: o que decide cobrança é só para olhar; do pedido, o dono muda o andamento e o endereço.
test('no pedido, só o andamento e o endereço abrem; a tentativa e o carrinho, nada', async ({
  page,
}) => {
  await login({ page, user: testUser })

  await page.goto(`${STORE_URL}/admin/collections/orders/${ids.normal}`)
  const street = page.locator('#field-delivery__street')
  await expect(street).toBeEditable()
  await expect(page.locator('#field-contact__name')).toBeDisabled()
  const status = page.locator('#field-status')
  await expect(status).toContainText('Cancelar não devolve o dinheiro. Reembolse no Mercado Pago.')
  // Sem o "x" que limparia o andamento.
  await expect(status.locator('.clear-indicator')).toHaveCount(0)
  await status.locator('.rs__control').click()
  await expect(page.locator('.rs__option')).toHaveText(['Processando', 'Concluído', 'Cancelado'])
  await page.getByRole('option', { name: 'Cancelado' }).click()
  await street.fill('Rua Corrigida')
  await page.locator('#action-save').click()
  await expect(page.locator('.payload-toast-container')).toContainText('sucesso')
  await page.reload()
  await expect(street).toHaveValue('Rua Corrigida')
  await expect(status.locator('.rs__single-value')).toHaveText('Cancelado')
  // Nem pelo teclado.
  await status.locator('input').first().focus()
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  await expect(status.locator('.rs__single-value')).toHaveText('Cancelado')

  for (const slug of ['orders', 'transactions', 'carts']) {
    await page.goto(`${STORE_URL}/admin/collections/${slug}`)
    await expect(page.locator('.list-header')).toBeVisible()
    await expect(page.locator(`a[href$="/collections/${slug}/create"]`)).toHaveCount(0)
  }
  await page.goto(`${STORE_URL}/admin/collections/transactions/${ids.attempt}`)
  await expect(page.locator('#field-mercadopago__paymentId')).toHaveValue(PAYMENT_ID)
  await expect(page.locator('#action-save')).toHaveCount(0)
})

// O nome vem do próprio pedido, sem esperar a conta: a conta tem outro nome, e a coluna mostra o
// do pedido nas duas larguras. A célula do Payload busca o da conta ao abrir, se a linha está na
// altura da tela, e depois só quando a célula entra na tela: no celular, com a coluna fora, à
// direita, a linha que abre abaixo da tela dizia "<Nenhum(a) Cliente>".
test('a lista de pedidos mostra o nome da cliente, também no celular', async ({ page }) => {
  await login({ page, user: testUser })
  for (const size of [
    { width: 1440, height: 900 },
    { width: 320, height: 700 },
  ]) {
    await page.setViewportSize(size)
    await page.goto(`${STORE_URL}/admin/collections/orders`)
    const row = page.getByRole('row').filter({ hasText: orderCode })
    await expect(row.locator('.cell-customer')).toHaveText(CUSTOMER_NAME)
  }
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
