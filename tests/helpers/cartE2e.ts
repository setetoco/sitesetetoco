import { expect, type Page } from '@playwright/test'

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
