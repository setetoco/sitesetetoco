import { devices, expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { FIXTURE_PRODUCTS } from '../helpers/catalogFixtures'
import {
  CART_PATH,
  DESKTOP,
  EMPTY_CART_TITLE,
  emptyCartSeen,
  GUIDE,
  guideProduct,
  openCartWithGuide,
  recordEmptyCart,
} from '../helpers/cartE2e'
import { base, holdCartReads, newCustomer, responseUsed } from '../helpers/checkoutE2e'

/**
 * O F5 no `/carrinho` na loja de produção (`pnpm test:perf`: `next build` + `next start`;
 * P-1214), com a leitura do carrinho (`GET /api/carts/<id>`) presa até o login daquela carga
 * responder e a página usá-lo: o esqueleto, nunca "Seu carrinho está vazio". No dev
 * (`tests/e2e/cart.e2e.spec.ts`, "carrinho: cliente logado") vale também a espera do StrictMode
 * no `useCartState`; na produção ela não existe, e quem segura a tela é o carrinho da conta
 * (logado) ou a chave salva no navegador (convidado, que monta o carrinho sem conta; D-0036).
 *
 * O catálogo do e2e é o que a subida do perf grava, uma vez: nada aqui o regrava nem o apaga
 * (na produção o `no-cache` dos ajudantes do dev não refaz o cache). Um login só (o limite do
 * login na produção é 10 por IP a cada 15 min). O `afterAll` apaga a cliente e os carrinhos
 * criados aqui.
 */

// O teste de origem é do computador (o projeto do e2e, em 1440 px); a diferença de produção
// aqui não depende do aparelho.
const desktop = devices['Desktop Chrome']
test.use({
  viewport: DESKTOP,
  userAgent: desktop.userAgent,
  deviceScaleFactor: desktop.deviceScaleFactor,
  isMobile: false,
  hasTouch: false,
})

/** O `GET /api/users/me` do login da loja (`src/providers/Auth`), sem consulta. */
const LOGIN_READ = `${base}/api/users/me`
const YELLOW = FIXTURE_PRODUCTS.find(({ slug }) => slug === 'e2e-catalogo-02')!

const customers: number[] = []
const carts: number[] = []

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000)
  expect((await request.get(guideProduct)).status(), 'o produto do catálogo do e2e').toBe(200)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  const context = { disableRevalidate: true }
  // Só o que este arquivo criou: o carrinho do convidado e a cliente, com o carrinho dela.
  for (const id of carts) await payload.delete({ collection: 'carts', id, context })
  for (const id of customers) {
    await payload.delete({ collection: 'carts', where: { customer: { equals: id } }, context })
    await payload.delete({ collection: 'users', id, context })
  }
})

const skeleton = (page: Page) => page.locator('[data-slot="cart-skeleton"]')
const cartLink = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Itens do carrinho' }).getByRole('link', { name: title })

/**
 * Carrega a `/carrinho` (`load`: o `goto` ou o F5) com a leitura do carrinho presa; espera o
 * login responder e a página usá-lo; confere o esqueleto à vista, sem "vazio"; solta a leitura.
 */
async function loadWithCartHeld(page: Page, load: () => Promise<unknown>) {
  const reads = await holdCartReads(page)
  const login = page.waitForResponse((response) => response.url() === LOGIN_READ)
  await load()
  await responseUsed(page, login)
  await expect
    .poll(() => reads.held(), { message: 'a leitura do carrinho presa' })
    .toBeGreaterThan(0)
  // O login já está na tela e o carrinho ainda não chegou: o esqueleto.
  await expect(skeleton(page)).toBeVisible()
  await expect(page.getByRole('main').getByRole('heading', { name: EMPTY_CART_TITLE })).toHaveCount(
    0,
  )
  reads.release()
}

test('convidado: F5 no /carrinho com a leitura do carrinho presa → esqueleto até o carrinho salvo chegar, nunca "vazio"', async ({
  page,
}) => {
  await recordEmptyCart(page)
  await openCartWithGuide(page)
  const [cartID, secret] = await page.evaluate(() => [
    localStorage.getItem('cart'),
    localStorage.getItem('cart_secret'),
  ])
  // O carrinho de convidado: o id e o segredo salvos no navegador.
  expect(secret).toEqual(expect.any(String))
  carts.push(Number(cartID))

  await loadWithCartHeld(page, () => page.reload())
  await expect(cartLink(page, GUIDE.title)).toBeVisible()
  await expect(page.getByText('1 item', { exact: true })).toBeVisible()
  await expect(skeleton(page)).toHaveCount(0)
  expect(await emptyCartSeen(page), '"vazio" apareceu antes do carrinho salvo').toBe(false)
})

test('cliente logado: abrir o /carrinho e o F5, com a leitura do carrinho presa → esqueleto até o carrinho da conta chegar, nunca "vazio"', async ({
  page,
}) => {
  // Cliente com um carrinho na conta, gravados pela API local, e o login neste contexto.
  const payload = await getPayload({ config })
  const { email, password } = await newCustomer()
  const { docs } = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  customers.push(docs[0]!.id)
  const product = await payload.find({
    collection: 'products',
    where: { slug: { equals: YELLOW.slug } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  await payload.create({
    collection: 'carts',
    data: {
      customer: docs[0]!.id,
      items: [{ product: product.docs[0]!.id, quantity: 2 }],
      currency: 'BRL',
    },
    context: { disableRevalidate: true },
  })
  const login = await page.request.post(`${base}/api/users/login`, { data: { email, password } })
  expect(login.status(), 'o login do arquivo').toBe(200)
  await recordEmptyCart(page)

  for (const load of [() => page.goto(`${base}${CART_PATH}`), () => page.reload()]) {
    await loadWithCartHeld(page, load)
    await expect(cartLink(page, YELLOW.title)).toBeVisible()
    await expect(page.getByText('2 itens', { exact: true })).toBeVisible()
    await expect(skeleton(page)).toHaveCount(0)
    expect(await emptyCartSeen(page), '"vazio" apareceu antes do carrinho da conta').toBe(false)
  }
})
