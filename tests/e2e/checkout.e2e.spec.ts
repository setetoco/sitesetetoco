import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page, type Request } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache, refreshPage, refreshProductPage } from '../helpers/devCache'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 9: moldura do checkout. Em `/checkout*` o cabeçalho, as
 * etapas e o rodapé são os do checkout (sem menu, busca nem mini-carrinho);
 * `/checkout` leva à Entrega.
 *
 * A Entrega só abre com um carrinho que pode ser comprado (a guarda leva o
 * carrinho vazio ao `/carrinho`; tarefa 13D). Cada teste põe o 13 na Pequena no
 * carrinho (contexto novo, carrinho de convidado) e chega à Entrega pelo
 * "Finalizar compra" do `/carrinho` ou pelo endereço (no dev, o StrictMode faz o
 * plugin apagar a chave do carrinho ao montar até a leitura dele voltar: a tela
 * espera o carrinho; tarefa 13D1B). O `beforeAll` grava o catálogo do e2e; o
 * `afterAll` apaga os carrinhos da rodada e o catálogo.
 */
const base = 'http://localhost:3000'
const entrega = `${base}/checkout/entrega`
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DESKTOP = { width: 1440, height: 900 }
const CART_PATH = '/carrinho'

const GUIDE = FIXTURE_PRODUCTS.find(({ slug }) => slug === 'e2e-catalogo-13')!
const SMALL = 'e2e-pequena'

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(200)
  // Também compila as rotas no dev, antes das checagens com prazo curto.
  for (const path of [CART_PATH, '/checkout/entrega']) {
    expect(await refreshPage(request, path), path).toBe(200)
  }
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  await deleteDocsCreatedSince(startedAt)
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  expect(await refreshProductPage(request, GUIDE.slug)).toBe(404)
})

/** O React já ligou os eventos neste elemento (o mesmo de cart.e2e.spec.ts). */
async function expectHydrated(target: Locator) {
  await expect(async () => {
    expect(
      await target.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps'))),
    ).toBe(true)
  }).toPass()
}

const headerCart = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Carrinho, / })

/** O 13 na Pequena no carrinho e a página `/carrinho` aberta (pelo mini-carrinho), em 1440 px. */
async function guideInCartPage(page: Page) {
  await page.setViewportSize(DESKTOP)
  await page.goto(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
  const buy = page
    .getByRole('region', { name: 'Informações de compra' })
    .getByRole('button', { name: 'Adicionar ao carrinho' })
  await expectHydrated(buy)
  await buy.click()
  await expect(headerCart(page)).toHaveAccessibleName('Carrinho, 1 item')
  await headerCart(page).click()
  await page
    .getByRole('dialog', { name: 'Seu carrinho' })
    .getByRole('link', { name: 'Ver carrinho completo' })
    .click()
  await expect(page).toHaveURL(`${base}${CART_PATH}`)
}

/**
 * Da `/carrinho` à Entrega pelo "Finalizar compra" do resumo, até a tela pronta
 * (o formulário à vista) e sem aviso na tela (o `<li>` do toast, focável, não é
 * alvo de toque).
 */
async function cartToDelivery(page: Page) {
  const finish = page
    .getByRole('complementary', { name: 'Resumo do pedido' })
    .getByRole('link', { name: 'Finalizar compra' })
  await expectHydrated(finish)
  await finish.click()
  await expect(page).toHaveURL(entrega)
  await expectDeliveryReady(page)
}

async function expectDeliveryReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 })
}

/** O `GET /api/users/me` do login da loja (`src/providers/Auth`), sem consulta. */
const LOGIN_READ = `${base}/api/users/me`
const CART_READ = /\/api\/carts\/\d+(\?|$)/

/**
 * A ordem da rede lenta, garantida: a leitura do carrinho salvo (`GET
 * /api/carts/<id>`) fica presa até a do login daquela navegação responder e a
 * página terminar de usar a resposta (ociosa: o login já está na tela). Cada
 * navegação tem o próprio marcador (o login de uma página anterior não conta).
 * Sem a resposta do login, o carrinho nunca chega: o teste falha no prazo, nunca
 * passa sem a corrida. `held()`: quantas leituras a navegação atual prendeu.
 */
async function holdCartReadsUntilLogin(page: Page) {
  const newNavigation = () => {
    let release = () => {}
    const loginUsed = new Promise<void>((resolve) => {
      release = resolve
    })
    return { loginUsed, release, held: 0 }
  }
  let navigation = newNavigation()
  /** De qual navegação é cada leitura do login. */
  const loginReads = new WeakMap<Request, ReturnType<typeof newNavigation>>()
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      navigation = newNavigation()
    } else if (request.url() === LOGIN_READ) {
      loginReads.set(request, navigation)
    }
  })
  page.on('response', async (response) => {
    const from = loginReads.get(response.request())
    if (!from) return
    await response.finished()
    // A página saiu no meio (outra navegação): o marcador dela já é outro.
    await page
      .evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())))
      .catch(() => {})
    from.release()
  })
  await page.route(CART_READ, async (route) => {
    if (route.request().method() === 'GET') {
      const from = navigation
      from.held += 1
      await from.loginUsed
    }
    await route.continue()
  })
  return { held: () => navigation.held }
}

/** A Entrega aberta com o 13 na Pequena no carrinho. */
async function openDelivery(page: Page) {
  await guideInCartPage(page)
  await cartToDelivery(page)
}

test.describe('moldura do checkout', () => {
  test('/checkout redireciona para a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    await page.goto(`${base}/checkout`)
    await expect(page).toHaveURL(entrega)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeAttached()
    await expect(page).toHaveTitle(/^Entrega — Finalizar compra/)
  })

  // Spec, "Telas" 11 e 14: abrir pelo endereço e o F5 mantêm a Entrega. A leitura do
  // carrinho salvo chega depois da do login (como numa rede lenta), em cada uma das 3
  // navegações: o carrinho ainda chegando não é carrinho vazio.
  test('abrir pelo endereço e recarregar mantêm a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    const cartReads = await holdCartReadsUntilLogin(page)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao abrir').toBeGreaterThan(0)
    await page.reload()
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao recarregar').toBeGreaterThan(0)
    await page.goto(`${base}/checkout`)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas em /checkout').toBeGreaterThan(0)
  })

  test('em /checkout/entrega não há menu, busca nem mini-carrinho', async ({ page }) => {
    await openDelivery(page)
    const banner = page.getByRole('banner')
    await expect(banner).toHaveCount(1)
    await expect(banner.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveAttribute(
      'href',
      '/carrinho',
    )
    await expect(banner.getByText('Pagamento seguro pelo Mercado Pago')).toBeAttached()
    await expect(banner.getByRole('link', { name: 'Loja 7 Toco' })).toHaveAttribute('href', '/')

    await expect(page.getByRole('navigation', { name: 'Categorias' })).toHaveCount(0)
    await expect(page.getByText(/Busque por/)).toHaveCount(0)
    await expect(banner.getByRole('link', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(banner.getByRole('button', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveCount(0)

    // o que continua em toda rota: "Ir para o conteúdo" e o <main id="conteudo">
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toHaveAttribute(
      'href',
      '#conteudo',
    )
    await expect(page.locator('main#conteudo')).toHaveCount(1)
  })

  test('a etapa atual tem aria-current', async ({ page }) => {
    await openDelivery(page)
    const steps = page.getByRole('navigation', { name: 'Etapas da compra' })
    await expect(steps.locator('[aria-current="step"]')).toHaveText(/Entrega/)
    await expect(steps.locator('[aria-current]')).toHaveCount(1)
    await expect(steps.getByRole('link', { name: /Carrinho/ })).toHaveAttribute('href', '/carrinho')
  })

  test('noindex', async ({ page }) => {
    await openDelivery(page)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    )
  })

  test('rodapé da loja e do checkout usam a mesma linha legal', async ({ page }) => {
    const legalLine = () =>
      page
        .getByRole('contentinfo')
        .locator('[data-slot="legal-line"]')
        .evaluate((el) => el.textContent)
    await guideInCartPage(page)
    const storeLine = await legalLine()
    expect(storeLine).toMatch(/^© \d{4} Loja 7 Toco/)
    await cartToDelivery(page)
    const footer = page.getByRole('contentinfo')
    expect(await legalLine()).toBe(storeLine)
    await expect(footer.getByRole('list', { name: 'Formas de pagamento aceitas' })).toHaveText(
      /Pix\s*Visa\s*Master\s*Elo/,
    )
    await expect(footer.getByText('Boleto')).toHaveCount(0)
  })

  test('fora do checkout a moldura é a da loja', async ({ page }) => {
    await page.goto(`${base}/carrinho`)
    await expect(page.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toHaveCount(0)
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await openDelivery(page)
      await page.setViewportSize({ width, height })
      await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toBeVisible()

      // Página inteira: cabeçalho, etapas, conteúdo e rodapé.
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
      ).toEqual([])

      await page.screenshot({ path: testInfo.outputPath(`checkout-${width}.png`), fullPage: true })
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    for (const root of ['header', '#conteudo', 'footer']) {
      expect(await smallTouchTargets(page, root), root).toEqual([])
    }
  })
})
