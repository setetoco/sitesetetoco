import { expect, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'

import { FIXTURE_PRODUCTS, type FixtureProduct } from './catalogFixtures'
import { expectHydrated } from './hydration'
import { STORE_URL } from './storeUrl'

/**
 * O carrinho no e2e (cart, shipping e checkout*): o 13 na Pequena do catálogo do e2e
 * (tests/helpers/catalogFixtures.ts), o "Adicionar ao carrinho" da página do produto, o
 * carrinho do cabeçalho e o caminho até a `/carrinho` pelo mini-carrinho (sem `page.goto`:
 * o carrinho segue na memória da página).
 */
export const DESKTOP = { width: 1440, height: 900 }
export const CART_PATH = '/carrinho'

/** O 13: Pequena R$ 32,90 com 5 em estoque, Grande esgotada. */
export const GUIDE = FIXTURE_PRODUCTS.find(({ slug }) => slug === 'e2e-catalogo-13')!
/** Valor do `?variacao` da Pequena (src/lib/product/selection.ts). */
export const SMALL = 'e2e-pequena'
/** A página do 13 na Pequena. */
export const guideProduct = `${STORE_URL}/produto/${GUIDE.slug}?variacao=${SMALL}`

/** O botão do carrinho no cabeçalho da loja ("Carrinho, N itens"; sem JavaScript é link). */
export const headerCart = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Carrinho, / })
/** O mini-carrinho aberto pelo `headerCart`. */
export const miniCart = (page: Page) => page.getByRole('dialog', { name: 'Seu carrinho' })
/** O "Adicionar ao carrinho" da página do produto. */
export const buyButton = (page: Page) =>
  page
    .getByRole('region', { name: 'Informações de compra' })
    .getByRole('button', { name: 'Adicionar ao carrinho' })

/** Abre a página do produto em 1440 px e espera a hidratação do "Adicionar ao carrinho". */
export async function openProduct(
  page: Page,
  product: FixtureProduct = GUIDE,
  query = `?variacao=${SMALL}`,
) {
  await page.setViewportSize(DESKTOP)
  await page.goto(`${STORE_URL}/produto/${product.slug}${query}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.title)
  await expectHydrated(buyButton(page))
}

/** O "Adicionar ao carrinho" da página do produto, depois de o React ligar os eventos nele. */
export async function addToCart(page: Page) {
  await expectHydrated(buyButton(page))
  await buyButton(page).click()
}

/**
 * Vai para a `/carrinho` pelo mini-carrinho ("Ver carrinho completo"): o carrinho segue na
 * memória. Termina com a página do carrinho e o título dela.
 */
export async function goToCartPage(page: Page) {
  await headerCart(page).click()
  await miniCart(page).getByRole('link', { name: 'Ver carrinho completo' }).click()
  await expect(page).toHaveURL(`${STORE_URL}${CART_PATH}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seu carrinho')
}

/** O título do carrinho vazio na `/carrinho`. */
export const EMPTY_CART_TITLE = 'Seu carrinho está vazio'

/**
 * Marca em `window.__cartEmptySeen` se o conteúdo da página (`main`; o cabeçalho tem o
 * "vazio" do mini-carrinho, escondido) mostrou "Seu carrinho está vazio" em algum momento,
 * desde antes de a página carregar. Vale para cada carga da página (também a recarga), que
 * recomeça a marca.
 */
export async function recordEmptyCart(page: Page) {
  await page.addInitScript((title) => {
    const seen = window as unknown as { __cartEmptySeen: boolean }
    seen.__cartEmptySeen = false
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent?.includes(title)) seen.__cartEmptySeen = true
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }, EMPTY_CART_TITLE)
}
export const emptyCartSeen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cartEmptySeen: boolean }).__cartEmptySeen)

/** O 13 na Pequena no carrinho (o cabeçalho com "1 item") e a `/carrinho` aberta, em 1440 px. */
export async function openCartWithGuide(page: Page) {
  await openProduct(page)
  await addToCart(page)
  await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
  await goToCartPage(page)
}

/**
 * Cliente (perfil `customer`) com um carrinho na conta, gravados pela API local, e já logada
 * neste contexto (o cookie do `POST /api/users/login` vale para a página). Devolve o id da
 * cliente; quem chama apaga a cliente e o carrinho no fim.
 */
export async function customerWithCart(
  page: Page,
  items: { product: number; variant?: number; quantity: number }[],
): Promise<number> {
  return signedInCustomer(page, items)
}

/**
 * Cliente (perfil `customer`) gravada pela API local e já logada neste contexto; com `items`,
 * também um carrinho na conta. Devolve o id da cliente; quem chama apaga a cliente e o
 * carrinho no fim.
 */
export async function signedInCustomer(
  page: Page,
  items?: { product: number; variant?: number; quantity: number }[],
): Promise<number> {
  const payload = await getPayload({ config })
  const email = `e2e-carrinho-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
  const password = 'senha-do-e2e-do-carrinho'
  const user = await payload.create({
    collection: 'users',
    data: { email, password, name: 'Cliente do e2e', roles: ['customer'] },
    // Como no cadastro da loja: num banco sem contas (o da CI), a 1ª viraria admin (`ensureFirstUserIsAdmin`).
    context: { disableRevalidate: true, publicSignup: true },
  })
  if (items) {
    await payload.create({
      collection: 'carts',
      data: { customer: user.id, items, currency: 'BRL' },
      context: { disableRevalidate: true },
    })
  }
  const response = await page.request.post(`${STORE_URL}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status(), 'o login da cliente do e2e').toBe(200)
  return user.id
}
