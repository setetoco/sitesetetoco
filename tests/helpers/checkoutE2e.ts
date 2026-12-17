import AxeBuilder from '@axe-core/playwright'
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogFixtures, FIXTURE_PRODUCTS, seedCatalogFixtures } from './catalogFixtures'
import { deleteDocsCreatedSince } from './cleanup'
import { refreshDevCache, refreshPage, refreshProductPage } from './devCache'
import { withScriptlessCopy } from './scriptless'
import { smallTouchTargets } from './touch'
import { expectHydrated } from './hydration'
import { STORE_URL } from './storeUrl'

/**
 * O carrinho e a Entrega do checkout no e2e (tests/e2e/checkout*.e2e.spec.ts): o 13
 * na Pequena (R$ 32,90) do catálogo do e2e, posto no carrinho de uma cliente com conta
 * (só compra quem tem conta, D-0036), e a Entrega aberta pelo "Finalizar compra" do
 * `/carrinho`. O caminho de quem chega sem conta (o bloco da conta na Entrega) tem os
 * testes dele, com `{ guest: true }`.
 */
export const base = STORE_URL
export const entrega = `${base}/checkout/entrega`
const DESKTOP = { width: 1440, height: 900 }
const CART_PATH = '/carrinho'
/** A leitura do carrinho salvo (`GET /api/carts/<id>`), que a guarda da Entrega espera. */
export const CART_READ = /\/api\/carts\/\d+(\?|$)/

const GUIDE = FIXTURE_PRODUCTS.find(({ slug }) => slug === 'e2e-catalogo-13')!
const SMALL = 'e2e-pequena'

/**
 * O `beforeAll` dos specs do checkout: grava o catálogo do e2e e compila no dev as
 * rotas, antes das checagens com prazo curto.
 */
export async function seedCheckoutCatalog(request: APIRequestContext) {
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(200)
  for (const path of [CART_PATH, '/checkout/entrega']) {
    expect(await refreshPage(request, path), path).toBe(200)
  }
}

/** O `afterAll`: apaga os carrinhos da rodada (criados desde `startedAt`) e o catálogo. */
export async function deleteCheckoutCatalog(request: APIRequestContext, startedAt: Date) {
  const payload = await getPayload({ config })
  await deleteDocsCreatedSince(startedAt)
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(404)
}

/**
 * Marca o carrinho como comprado no banco, como o webhook do pagamento faz ao criar o
 * pedido (`src/payments/mercadopago/settle.ts`): os e2e respondem o estado da compra pelo
 * `page.route`, e o carrinho de verdade segue no banco.
 */
export async function markCartPurchased(cartID: number | string | null) {
  const payload = await getPayload({ config })
  const marked = await payload.db.updateOne({
    collection: 'carts',
    id: Number(cartID),
    data: { purchasedAt: new Date().toISOString() },
  })
  expect(marked?.purchasedAt, `carrinho ${cartID} marcado como comprado`).toBeTruthy()
}

/** Reexportado: os specs do checkout o importam daqui. */
export { expectHydrated }

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/**
 * Espera o fim das animações finitas (a entrada dos cartões e do resumo, as transições):
 * nada é medido no meio delas. O brilho infinito do esqueleto fica de fora.
 */
export async function waitForFiniteAnimations(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  )
}

/** As violações WCAG 2.2 AA da página inteira, em "regra: alvo | alvo". */
export async function axeViolationsOf(page: Page): Promise<string[]> {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  return found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)
}

/** Página inteira (cabeçalho, etapas, conteúdo e rodapé) sem violação WCAG 2.2 AA. */
export async function expectNoAxeViolations(page: Page) {
  await waitForFiniteAnimations(page)
  expect(await axeViolationsOf(page), `axe em ${page.viewportSize()?.width} px`).toEqual([])
}

export const cartSummary = (page: Page) =>
  page.getByRole('complementary', { name: 'Resumo do pedido' })

/** O botão do carrinho no cabeçalho da loja ("Carrinho, N itens"). */
export const headerCart = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Carrinho, / })

/** A página do 13 na Pequena. */
export const guideProduct = `${base}/produto/${GUIDE.slug}?variacao=${SMALL}`

/** O "Adicionar ao carrinho" da página do produto, depois de o React ligar os eventos nele. */
export async function addToCart(page: Page) {
  const buy = page
    .getByRole('region', { name: 'Informações de compra' })
    .getByRole('button', { name: 'Adicionar ao carrinho' })
  await expectHydrated(buy)
  await buy.click()
}

/**
 * Só compra quem tem conta (D-0036): uma cliente nova (perfil `customer`), gravada pela API
 * local e logada neste contexto (o cookie do `POST /api/users/login` vale para a página). O
 * contexto que já tem conta fica com ela (o 2º carrinho do mesmo teste é da mesma cliente).
 * Sai no `afterAll` (`deleteDocsCreatedSince`). Devolve o e-mail da conta.
 */
async function signInCustomer(page: Page): Promise<string> {
  const me = await asAccount(page, '/api/users/me')
  const signedIn = ((await me.json()) as { user?: { email?: string } | null }).user
  if (signedIn?.email) return signedIn.email
  const { email, password } = await newCustomer()
  const response = await page.request.post(`${base}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status(), 'login da cliente do e2e').toBe(200)
  return email
}

/**
 * Um GET da API com a sessão deste contexto. O cookie de login só vale com a origem da loja: a
 * lista `csrf` do Payload barra o pedido sem `Origin` (o `page.request` não o manda), que então
 * chega como visitante.
 */
export function asAccount(page: Page, path: string) {
  return page.request.get(`${base}${path}`, { headers: { Origin: base } })
}

/** A senha de toda conta de `newCustomer` (o teste que entra de novo a usa). */
export const CUSTOMER_PASSWORD = 'senha-do-e2e-do-checkout'

/** Uma conta de cliente nova, confirmada, pela API local (sai no `afterAll`). */
export async function newCustomer(): Promise<{ email: string; password: string }> {
  const payload = await getPayload({ config })
  const email = `e2e-checkout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
  const password = CUSTOMER_PASSWORD
  await payload.create({
    collection: 'users',
    data: { email, password, name: 'Cliente do e2e', roles: ['customer'] },
    context: { disableRevalidate: true },
  })
  return { email, password }
}

/**
 * O 13 na Pequena no carrinho e a página `/carrinho` aberta (pelo mini-carrinho), em 1440 px,
 * com a cliente já logada (`signInCustomer`); `{ guest: true }`: sem conta. Devolve o e-mail
 * da conta (o que a Entrega mostra, só leitura); sem conta, `null`.
 */
export async function guideInCartPage(page: Page, { guest = false } = {}): Promise<string | null> {
  const email = guest ? null : await signInCustomer(page)
  await page.setViewportSize(DESKTOP)
  await page.goto(guideProduct)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
  await addToCart(page)
  await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
  await headerCart(page).click()
  await page
    .getByRole('dialog', { name: 'Seu carrinho' })
    .getByRole('link', { name: 'Ver carrinho completo' })
    .click()
  await expect(page).toHaveURL(`${base}${CART_PATH}`)
  return email
}

/**
 * Da `/carrinho` à Entrega pelo "Finalizar compra" do resumo, até a tela pronta
 * (o formulário à vista) e sem aviso na tela (o `<li>` do toast, focável, não é
 * alvo de toque).
 */
export async function cartToDelivery(page: Page) {
  const finish = cartSummary(page).getByRole('link', { name: 'Finalizar compra' })
  await expectHydrated(finish)
  await finish.click()
  await expect(page).toHaveURL(entrega)
  await expectDeliveryReady(page)
}

export async function expectDeliveryReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 })
}

/** A Entrega aberta com o 13 na Pequena no carrinho da conta. Devolve o e-mail da conta. */
export async function openDelivery(page: Page): Promise<string> {
  const email = await guideInCartPage(page)
  await cartToDelivery(page)
  return email!
}

/**
 * Uma tela do checkout aberta sem JavaScript (spec "Telas" 18; docs/04-frontend/formularios.md Formulários
 * 7): o `h1`, o aviso e nada do que só funciona com JavaScript (o esqueleto de
 * `skeletonSlot`, um botão morto). O axe em 1440 e 320 px, com o toque de 44 px e sem
 * rolagem lateral em 320 px, rodam na cópia da página (`withScriptlessCopy`). O
 * `getByText` e o `getByRole` do Playwright pulam o `<noscript>`: o aviso é achado por CSS.
 */
export async function expectCheckoutWithoutScripts(
  browser: Browser,
  path: string,
  { title, skeletonSlot }: { title: string; skeletonSlot: string },
) {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP })
  try {
    const page = await context.newPage()
    await page.goto(`${base}${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    const notice = page.getByRole('main').locator('noscript > p')
    await expect(notice).toHaveText('Ative o JavaScript para finalizar a compra.')
    await expect(notice).toBeVisible()
    await expect(page.locator(`[data-slot="${skeletonSlot}"]`)).toHaveCount(1)
    await expect(page.locator(`[data-slot="${skeletonSlot}"]`)).toBeHidden()
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveCount(0)

    await withScriptlessCopy(page, browser, (copy) => expectNoAxeViolations(copy))
    await page.setViewportSize({ width: 320, height: 800 })
    await withScriptlessCopy(page, browser, async (copy) => {
      await expectNoAxeViolations(copy)
      expect(await smallTouchTargets(copy, 'body')).toEqual([])
      expect(await copy.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      )
    })
  } finally {
    await context.close()
  }
}
