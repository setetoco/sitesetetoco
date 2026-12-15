import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '@/payload.config'

import { seedCatalogFixtures } from '../helpers/catalogFixtures'
import { storedCheckoutData } from '../helpers/checkoutData'
import { base, expectNoAxeViolations, newCustomer } from '../helpers/checkoutE2e'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Meus pedidos, a tela do pedido e a desistência (parte 5 do checkout, passos 7 a 9), no navegador: a lista da
 * conta, o pedido pelo código, o 404 do pedido de outra conta, a volta do login, o menu da conta
 * no celular e a impressão sem a moldura da loja. Os pedidos nascem pela API local, como a
 * liquidação os grava (o retrato, a entrega, o frete e a tentativa paga). Dados fictícios.
 */
const startedAt = new Date()

type Account = { email: string; password: string; id: number }

async function customerWithOrders(count: number): Promise<{ account: Account; codes: string[] }> {
  const payload = await getPayload({ config })
  const { email, password } = await newCustomer()
  const {
    docs: [user],
  } = await payload.find({ collection: 'users', where: { email: { equals: email } }, limit: 1 })
  // Um item com a página do produto no ar: o nome dele é link (P-1310).
  if (count > 0) await seedCatalogFixtures(payload)
  const {
    docs: [product],
  } = await payload.find({
    collection: 'products',
    where: { slug: { equals: 'e2e-catalogo-01' } },
    depth: 0,
    limit: 1,
  })
  if (count > 0 && !product) throw new Error('Produto e2e-catalogo-01 fora do catálogo do e2e')
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    const tx = await payload.create({
      collection: 'transactions',
      data: {
        customer: user!.id,
        amount: 11850,
        currency: 'BRL',
        paymentMethod: 'mercadopago',
        status: 'succeeded',
        mercadopago: {
          paymentId: `e2e-${Date.now()}-${i}`,
          paymentMethodId: 'pix',
          paidAmount: 11850,
        },
      },
    })
    const order = await payload.create({
      collection: 'orders',
      data: {
        customer: user!.id,
        amount: 11850,
        currency: 'BRL',
        status: 'processing',
        transactions: [tx.id],
        items: [
          {
            product: product?.id,
            quantity: 2,
            title: 'Vela de sete dias',
            variantTitle: 'Cor: Branca',
            unitPrice: 5000,
          },
        ],
        ...storedCheckoutData(),
      },
    })
    await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
    codes.unshift(order.code!)
  }
  return { account: { email, password, id: user!.id }, codes }
}

async function signIn(page: Page, { email, password }: Account) {
  const response = await page.request.post(`${base}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status()).toBe(200)
}

/** Em 320 px: axe, toque de 44 px e sem rolagem lateral. */
async function expectNarrowAccessible(page: Page) {
  await page.setViewportSize({ width: 320, height: 800 })
  await expectNoAxeViolations(page)
  expect(await smallTouchTargets(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
}

test.afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

test.describe('Meus pedidos', () => {
  test('a lista da conta, do mais novo, e o pedido pelo código; axe, toque e largura', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(2)
    await signIn(page, account)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/orders`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meus pedidos')
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
      codes.map((code) => `Pedido ${code}`),
    )
    await expectNoAxeViolations(page)
    await expectNarrowAccessible(page)

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('link', { name: `Ver pedido ${codes[0]}` }).click()
    await expect(page).toHaveURL(`${base}/orders/${codes[0]}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${codes[0]}`)
    const items = page.getByRole('region', { name: 'Itens' })
    await expect(items.getByRole('link', { name: 'Vela de sete dias' })).toHaveAttribute(
      'href',
      '/produto/e2e-catalogo-01',
    )
    await expect(items).toContainText('Cor: Branca')
    const summary = page.getByRole('region', { name: 'Resumo' })
    await expect(summary).toContainText('Desconto Pix')
    await expect(summary).toContainText('Pix')
    await expect(page.getByRole('region', { name: 'Entrega' })).toContainText('CEP 01310-100')
    // Nada do contato: nem CPF, nem telefone.
    await expect(page.getByRole('main')).not.toContainText(storedCheckoutData().contact.cpf)
    await expect(page.getByRole('main')).not.toContainText(storedCheckoutData().contact.phone)
    await expectNoAxeViolations(page)
    await expectNarrowAccessible(page)
  })

  test('pedido de outra conta: o mesmo 404 de um que não existe', async ({ page }) => {
    const { codes } = await customerWithOrders(1)
    const { account } = await customerWithOrders(0)
    await signIn(page, account)
    for (const code of [codes[0], 'ZZZ-ZZZZ']) {
      const response = await page.goto(`${base}/orders/${code}`)
      expect(response?.status()).toBe(404)
    }
  })

  test('sem login: "Entrar", que volta à mesma página da lista', async ({ page }) => {
    await page.goto(`${base}/orders?pagina=2`)
    await expect(page).toHaveURL(`${base}/login?redirect=${encodeURIComponent('/orders?pagina=2')}`)
  })

  test('sem login: "Entrar", que volta ao pedido', async ({ page }) => {
    await page.goto(`${base}/orders/K7P-2Q9M`)
    await expect(page).toHaveURL(`${base}/login?redirect=${encodeURIComponent('/orders/K7P-2Q9M')}`)
  })

  test('no celular, o menu da conta leva aos pedidos', async ({ page }) => {
    const { account } = await customerWithOrders(1)
    await signIn(page, account)
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(`${base}/account`)
    const menu = page.getByRole('navigation', { name: 'Minha conta' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('link', { name: 'Minha conta' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await menu.getByRole('link', { name: 'Meus pedidos' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meus pedidos')
  })

  test('imprimir o pedido: só o pedido, sem a moldura da loja nem o menu da conta', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${codes[0]}`)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('header').first()).toBeHidden()
    await expect(page.locator('footer').first()).toBeHidden()
    // `getByRole` ignora o que está escondido: aqui, pelo seletor, para provar que existe e some.
    const menus = page.locator('nav[aria-label="Minha conta"]')
    await expect(menus).toHaveCount(2)
    for (const nav of await menus.all()) await expect(nav).toBeHidden()
    const back = page.locator('#conteudo a[href="/orders"]')
    await expect(back).not.toHaveCount(0)
    for (const link of await back.all()) await expect(link).toBeHidden()
    await expect(page.getByRole('region', { name: 'Itens' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Resumo' })).toBeVisible()
  })

  test('desistir da compra: pergunta, motivo, confirmação com a hora, e a situação muda; axe, toque e largura', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    const section = page.getByRole('region', { name: 'Desistir da compra' })
    await section.getByRole('button', { name: 'Desistir da compra' }).click()
    await expect(
      section.getByRole('heading', { name: 'Quer mesmo desistir deste pedido?' }),
    ).toBeFocused()
    await section.getByRole('radio', { name: 'Mudei de ideia' }).check()
    await expectNarrowAccessible(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await section.getByRole('button', { name: 'Confirmar desistência' }).click()
    const done = section.getByRole('status')
    await expect(done).toContainText(/Desistência recebida em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\./)
    await expect(done).toBeFocused()
    // A página lida de novo: a situação do pedido mudou, e recarregar mostra a mesma confirmação.
    await expect(page.getByText('Desistência recebida', { exact: true })).toBeVisible()
    await page.reload()
    await expect(section.getByRole('status')).toContainText('Desistência recebida em')
    await expect(section.getByRole('button')).toHaveCount(0)
    await expectNarrowAccessible(page)
  })
})
