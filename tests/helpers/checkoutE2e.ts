import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type Response,
} from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogPages, seedCatalogPages } from './catalogE2e'
import { CART_PATH, DESKTOP, GUIDE, openCartWithGuide } from './cartE2e'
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
/** A leitura do carrinho salvo (`GET /api/carts/<id>`), que a guarda da Entrega espera. */
export const CART_READ = /\/api\/carts\/\d+(\?|$)/

/** O 13 na página dele, o `/carrinho` e a Entrega: o que os specs do checkout abrem primeiro. */
const CHECKOUT_PAGES = { products: [GUIDE], paths: [CART_PATH, '/checkout/entrega'] }

/**
 * O `beforeAll` dos specs do checkout: grava o catálogo do e2e e compila no dev as
 * rotas, antes das checagens com prazo curto.
 */
export async function seedCheckoutCatalog(request: APIRequestContext) {
  await seedCatalogPages(request, CHECKOUT_PAGES)
}

/** O `afterAll`: apaga os carrinhos da rodada (criados desde `startedAt`) e o catálogo. */
export async function deleteCheckoutCatalog(request: APIRequestContext, startedAt: Date) {
  await deleteCatalogPages(request, startedAt, CHECKOUT_PAGES)
}

/**
 * Prende as leituras do carrinho salvo (`CART_READ`, só o GET) desta página até `release()`;
 * depois dele, todas passam. `held()`: quantas ficaram presas. É a rede lenta com a ordem
 * garantida (o login ou o estado da compra responde antes do carrinho), sem prazo: sem o
 * `release()`, o carrinho nunca chega.
 */
export async function holdCartReads(page: Page) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let held = 0
  await page.route(CART_READ, async (route) => {
    if (route.request().method() === 'GET') {
      held += 1
      await released
    }
    await route.continue()
  })
  return { release, held: () => held }
}

/** A resposta chegou inteira e a página terminou de usá-la (ociosa depois dela). */
export async function responseUsed(page: Page, response: Promise<Response>) {
  await (await response).finished()
  await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())))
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
  await openCartWithGuide(page)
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
  await expectDeliveryReady(page)
}

/**
 * A Entrega pronta: no endereço dela (a guarda não levou ao `/carrinho`), o formulário à
 * vista e nenhum aviso na tela (o `<li>` do toast, focável, não é alvo de toque).
 */
export async function expectDeliveryReady(page: Page) {
  await expect(page).toHaveURL(entrega)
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
