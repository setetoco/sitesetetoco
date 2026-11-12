import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { refreshDevCache, refreshPage, refreshProductPage } from '../helpers/devCache'

/**
 * Carrinho num navegador de verdade (spec docs/superpowers/specs/2026-11-11-carrinho-design.md,
 * "A página `/carrinho`" e "Provas"), com o catálogo do e2e (tests/helpers/catalogFixtures.ts):
 * o 13 (Pequena R$ 32,90 com 5 em estoque, Grande esgotada) e as velas simples 02 e 03.
 *
 * No dev, o StrictMode faz o plugin apagar o carrinho de convidado ao montar a página
 * (Ruling 10): um `page.goto` ou recarregar perde o carrinho. Cada teste começa num
 * contexto novo (carrinho vazio), adiciona e só anda pela navegação do próprio site
 * (link do cartão, "Ver carrinho completo", link de categoria).
 *
 * Como em product.e2e.spec.ts: o `beforeAll` grava o que falta do catálogo e regrava
 * o cache do dev (a revalidação `'max'` serve a página velha uma vez); o `afterAll`
 * apaga os carrinhos da rodada e o catálogo, e regrava. Partes: 12B (fluxos principais
 * e sem JavaScript, abaixo); a 12C (estoque baixado, contas, acessibilidade, barra do
 * celular) entra em `describe`s próprios no fim, com estes mesmos ajudantes.
 */
const base = 'http://localhost:3000'
const DESKTOP = { width: 1440, height: 900 }
const CART_PATH = '/carrinho'
const CATEGORY_PATH = `/categoria/${FIXTURE_CATEGORY.slug}`

const bySlug = (n: number) =>
  FIXTURE_PRODUCTS.find((item) => item.slug === `e2e-catalogo-${String(n).padStart(2, '0')}`)!
const GUIDE = bySlug(13)
const YELLOW = bySlug(2)
const BLUE = bySlug(3)
/** Valor do `?variacao` da Pequena (src/lib/product/selection.ts) e o estoque dela. */
const SMALL = 'e2e-pequena'
const SMALL_STOCK = GUIDE.variants!.find(({ option }) => option === SMALL)!.inventory

const EMPTY_TITLE = 'Seu carrinho está vazio'
const EMPTY_TEXT =
  'Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas.'

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  // Regrava e compila (o dev compila na 1ª visita): o produto (cache por slug, com os ids
  // de agora), a categoria (os cartões) e o carrinho (as categorias do carrinho vazio).
  for (const { slug } of [GUIDE, YELLOW, BLUE]) {
    expect(await refreshProductPage(request, slug), slug).toBe(200)
  }
  for (const path of [CATEGORY_PATH, CART_PATH]) {
    expect(await refreshPage(request, path), path).toBe(200)
  }
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  // Os carrinhos apontam para os produtos do e2e: saem antes deles.
  await payload.delete({
    collection: 'carts',
    where: { createdAt: { greater_than_equal: startedAt.toISOString() } },
    context: { disableRevalidate: true },
  })
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  for (const { slug } of [GUIDE, YELLOW, BLUE]) {
    expect(await refreshProductPage(request, slug), slug).toBe(404)
  }
})

/**
 * O React já ligou os eventos neste elemento (hidratação), sem esperar a rede parar
 * (o mesmo de product.e2e.spec.ts: `toPass` também repete num recarregamento do dev).
 */
async function expectHydrated(target: Locator) {
  await expect(async () => {
    expect(
      await target.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps'))),
    ).toBe(true)
  }).toPass()
}

const purchase = (page: Page) => page.getByRole('region', { name: 'Informações de compra' })
const buyButton = (page: Page) =>
  purchase(page).getByRole('button', { name: 'Adicionar ao carrinho' })
/** O botão do carrinho no cabeçalho (hidratado; sem JavaScript é link). */
const headerCart = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: /^Carrinho, / })
const miniCart = (page: Page) => page.getByRole('dialog', { name: 'Seu carrinho' })
/** A lista da página `/carrinho` (lá o cabeçalho é link: não há mini-carrinho). */
const cartList = (page: Page) => page.getByRole('list', { name: 'Itens do carrinho' })
const lineNames = (list: Locator) => list.locator('[data-cart-line-name]')
const cartLine = (list: Locator, title: string) =>
  list.getByRole('listitem').filter({ has: list.page().getByRole('link', { name: title }) })
const stepper = (line: Locator, title: string) =>
  line.getByRole('group', { name: `Quantidade de ${title}` })
const plus = (line: Locator) => line.getByRole('button', { name: 'Aumentar quantidade' })
const minus = (line: Locator) => line.getByRole('button', { name: 'Diminuir quantidade' })
/** A quantidade mostrada (o `<output>`, papel `status`, com o nome do campo para o leitor). */
async function expectQuantity(line: Locator, title: string, quantity: number) {
  await expect(stepper(line, title).getByRole('status')).toHaveText(
    `Quantidade de ${title}: ${quantity}`,
  )
}
const itemsLabel = (count: number) => (count === 1 ? '1 item' : `${count} itens`)

/** Abre a página do produto num contexto novo (carrinho vazio) e espera a hidratação. */
async function openProduct(page: Page, product = GUIDE, query = `?variacao=${SMALL}`) {
  await page.setViewportSize(DESKTOP)
  await page.goto(`${base}/produto/${product.slug}${query}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.title)
  await expectHydrated(buyButton(page))
}

/** "Adicionar ao carrinho" da página do produto: o aviso de sucesso e a contagem do cabeçalho. */
async function addOnProductPage(page: Page, count: number) {
  await buyButton(page).click()
  await expect(page.getByText('Item adicionado ao carrinho.').first()).toBeVisible()
  await expect(headerCart(page)).toHaveAccessibleName(`Carrinho, ${itemsLabel(count)}`)
}

/** A página da categoria do e2e (os cartões com "Adicionar ao carrinho"), já hidratada. */
async function openCategory(page: Page) {
  await page.setViewportSize(DESKTOP)
  await page.goto(`${base}${CATEGORY_PATH}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIXTURE_CATEGORY.title)
}

const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title, exact: true }) })

/** "Adicionar ao carrinho" do cartão; `count` = a contagem do cabeçalho depois. */
async function addOnCard(page: Page, title: string, count: number) {
  const button = card(page, title).getByRole('button', { name: 'Adicionar ao carrinho' })
  await expectHydrated(button)
  await button.click()
  await expect(headerCart(page)).toHaveAccessibleName(`Carrinho, ${itemsLabel(count)}`)
}

/** Vai para `/carrinho` pelo mini-carrinho ("Ver carrinho completo"): o carrinho segue na memória. */
async function goToCartPage(page: Page) {
  await headerCart(page).click()
  await miniCart(page).getByRole('link', { name: 'Ver carrinho completo' }).click()
  await expect(page).toHaveURL(`${base}${CART_PATH}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seu carrinho')
}

/** O 13 na Pequena no carrinho e a página `/carrinho` aberta. */
async function guideInCartPage(page: Page) {
  await openProduct(page)
  await addOnProductPage(page, 1)
  await goToCartPage(page)
  const line = cartLine(cartList(page), GUIDE.title)
  await expect(line).toHaveCount(1)
  return line
}

/**
 * Marca em `window.__cartEmptySeen` se o conteúdo da página (`main`; o cabeçalho tem o
 * "vazio" do mini-carrinho, escondido) mostrou "Seu carrinho está vazio" em algum momento,
 * desde antes de a página carregar.
 */
async function recordEmptyCart(page: Page) {
  await page.addInitScript((title) => {
    const seen = window as unknown as { __cartEmptySeen: boolean }
    seen.__cartEmptySeen = false
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent?.includes(title)) seen.__cartEmptySeen = true
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }, EMPTY_TITLE)
}
const emptyCartSeen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __cartEmptySeen: boolean }).__cartEmptySeen)

/** `target` fica escondido durante `ms` (o que sumiu não volta). */
async function expectStaysHidden(target: Locator, ms = 1_500) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    expect(await target.isVisible()).toBe(false)
    await target.page().waitForTimeout(100)
  }
}

test.describe('carrinho em 1440 px', () => {
  test('adicionar na página do produto: /carrinho mostra a linha, sem passar por "vazio"', async ({
    page,
  }) => {
    await recordEmptyCart(page)
    const line = await guideInCartPage(page)

    await expect(page.getByText(itemsLabel(1), { exact: true })).toBeVisible()
    await expect(line.getByText(FIXTURE_CATEGORY.title)).toBeVisible()
    await expect(line.getByText('Tamanho: Pequena')).toBeVisible()
    await expect(line.getByText('R$ 32,90')).toBeVisible()
    await expectQuantity(line, GUIDE.title, 1)
    await expect(
      page
        .getByRole('complementary', { name: 'Resumo do pedido' })
        .locator('p')
        .filter({ hasText: /^Subtotal/ }),
    ).toHaveText('SubtotalR$ 32,90')
    expect(await emptyCartSeen(page), '"vazio" apareceu no caminho').toBe(false)
  })

  test('o HTML do servidor nasce com o esqueleto, nunca "vazio"', async ({ request }) => {
    const html = await (await request.get(`${base}${CART_PATH}`)).text()
    expect(html).toContain('data-slot="cart-skeleton"')
    expect(html).not.toContain(EMPTY_TITLE)
  })

  test('"+" até o estoque trava com "Máximo disponível"; "−" desce até 1 e trava', async ({
    page,
  }) => {
    const line = await guideInCartPage(page)
    await expect(minus(line)).toHaveAttribute('aria-disabled', 'true')

    for (let quantity = 2; quantity <= SMALL_STOCK; quantity++) {
      await plus(line).click()
      await expectQuantity(line, GUIDE.title, quantity)
    }
    await expect(plus(line)).toHaveAttribute('aria-disabled', 'true')
    await expect(plus(line)).toHaveAccessibleDescription(`Máximo disponível: ${SMALL_STOCK}`)
    await expect(line.getByText(`Máximo disponível: ${SMALL_STOCK}`)).toBeVisible()
    await expect(line.getByText(`${SMALL_STOCK} × R$ 32,90`)).toBeVisible()
    await expect(line.getByText('R$ 164,50')).toBeVisible()
    await expect(page.getByText(itemsLabel(SMALL_STOCK), { exact: true })).toBeVisible()

    await minus(line).click()
    await expectQuantity(line, GUIDE.title, SMALL_STOCK - 1)
    await expect(plus(line)).not.toHaveAttribute('aria-disabled')
    await expect(line.getByText(/Máximo disponível/)).toHaveCount(0)
    for (let quantity = SMALL_STOCK - 2; quantity >= 1; quantity--) {
      await minus(line).click()
      await expectQuantity(line, GUIDE.title, quantity)
    }
    await expect(minus(line)).toHaveAttribute('aria-disabled', 'true')
    await expect(line.getByText(/ × R\$/)).toHaveCount(0)
    await expect(page.getByText(itemsLabel(1), { exact: true })).toBeVisible()
  })

  test('remover e "Desfazer": o item volta no mesmo lugar, com a quantidade; o foco segue a lista', async ({
    page,
  }) => {
    // Três linhas, na ordem em que entram: 02, 03 (cartões) e o 13 (página do produto).
    await openCategory(page)
    await addOnCard(page, YELLOW.title, 1)
    await addOnCard(page, BLUE.title, 2)
    await card(page, GUIDE.title).getByRole('link', { name: GUIDE.title, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
    await expectHydrated(buyButton(page))
    await addOnProductPage(page, 3)
    await goToCartPage(page)

    const list = cartList(page)
    const order = [YELLOW.title, BLUE.title, GUIDE.title]
    await expect(lineNames(list)).toHaveText(order)
    const blue = cartLine(list, BLUE.title)
    await plus(blue).click()
    await expectQuantity(blue, BLUE.title, 2)

    // Remover a do meio: o foco vai ao nome da próxima.
    await blue.getByRole('button', { name: `Remover ${BLUE.title}` }).click()
    await expect(lineNames(list)).toHaveText([YELLOW.title, GUIDE.title])
    await expect(list.getByRole('link', { name: GUIDE.title })).toBeFocused()
    const removed = page.getByText('Item removido do carrinho.')
    await expect(removed).toBeVisible()

    // "Desfazer": volta no lugar antigo, com a mesma quantidade, e o foco vai ao nome dela.
    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect(lineNames(list)).toHaveText(order)
    await expectQuantity(cartLine(list, BLUE.title), BLUE.title, 2)
    await expect(list.getByRole('link', { name: BLUE.title })).toBeFocused()
    await expect(removed).toBeHidden()
    await expectStaysHidden(removed)
    await expect(page.getByText(itemsLabel(4), { exact: true })).toBeVisible()

    // Remover a última: sem próxima, o foco vai ao nome da anterior.
    await cartLine(list, GUIDE.title)
      .getByRole('button', { name: `Remover ${GUIDE.title}` })
      .click()
    await expect(lineNames(list)).toHaveText([YELLOW.title, BLUE.title])
    await expect(list.getByRole('link', { name: BLUE.title })).toBeFocused()
  })

  test('carrinho vazio: o texto e os links das categorias; remover a última linha leva o foco ao título', async ({
    page,
  }) => {
    const payload = await getPayload({ config })
    const { docs } = await payload.find({
      collection: 'categories',
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
    })
    await page.setViewportSize(DESKTOP)
    await page.goto(`${base}${CART_PATH}`)
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: EMPTY_TITLE })).toBeVisible()
    await expect(main.getByText(EMPTY_TEXT)).toBeVisible()
    // Sem contagem ao lado do título com o carrinho vazio.
    await expect(main.getByText(/^\d+ ite(m|ns)$/)).toHaveCount(0)
    // As categorias do cadastro, na ordem dele (como a fileira da home), não uma lista fixa.
    const categoryLinks = main
      .getByRole('list')
      .filter({ has: page.getByRole('link', { name: FIXTURE_CATEGORY.title }) })
      .getByRole('link')
    await expect(categoryLinks).toHaveText(docs.map(({ title }) => title))
    const fixtureLink = categoryLinks.filter({ hasText: FIXTURE_CATEGORY.title })
    await expect(fixtureLink).toHaveAttribute('href', CATEGORY_PATH)

    // O link leva à categoria; um item entra e sai: volta o "vazio", com o foco no título.
    await expectHydrated(fixtureLink)
    await fixtureLink.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIXTURE_CATEGORY.title)
    await addOnCard(page, YELLOW.title, 1)
    await goToCartPage(page)
    await cartLine(cartList(page), YELLOW.title)
      .getByRole('button', { name: `Remover ${YELLOW.title}` })
      .click()
    await expect(main.getByRole('heading', { name: EMPTY_TITLE })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Seu carrinho' })).toBeFocused()
  })

  test('mini-carrinho: "+" e "−" mudam a quantidade, o subtotal e a contagem do cabeçalho', async ({
    page,
  }) => {
    await openProduct(page)
    await addOnProductPage(page, 1)
    await headerCart(page).click()
    const panel = miniCart(page)
    const line = cartLine(panel.getByRole('list', { name: 'Itens do carrinho' }), GUIDE.title)
    const subtotal = panel.locator('p').filter({ hasText: /^Subtotal/ })
    await expectQuantity(line, GUIDE.title, 1)

    await plus(line).click()
    await expectQuantity(line, GUIDE.title, 2)
    await expect(subtotal).toHaveText('SubtotalR$ 65,80')
    await expect(headerCart(page)).toHaveAccessibleName(`Carrinho, ${itemsLabel(2)}`)

    await minus(line).click()
    await expectQuantity(line, GUIDE.title, 1)
    await expect(subtotal).toHaveText('SubtotalR$ 32,90')
    await expect(headerCart(page)).toHaveAccessibleName(`Carrinho, ${itemsLabel(1)}`)
  })

  test('o link da linha abre o produto na variação dela (?variacao=)', async ({ page }) => {
    const line = await guideInCartPage(page)
    await line.getByRole('link', { name: GUIDE.title }).click()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
    await expect(purchase(page).getByRole('radio', { name: /^Pequena\b/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })
})

/**
 * Contexto sem JavaScript, já em `path`. O texto do `<noscript>` vira elementos, mas o
 * `getByText` e o `getByRole` do Playwright pulam o `<noscript>`: o aviso é achado por CSS.
 */
async function openWithoutScripts(browser: Browser, path: string) {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP })
  const page = await context.newPage()
  await page.goto(`${base}${path}`)
  return { context, page }
}

test.describe('carrinho sem JavaScript', () => {
  test('página do produto: "Ative o JavaScript para comprar." no lugar do botão', async ({
    browser,
  }) => {
    const { context, page } = await openWithoutScripts(browser, `/produto/${YELLOW.slug}`)
    try {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(YELLOW.title)
      const notice = purchase(page).locator('noscript > p')
      await expect(notice).toHaveText('Ative o JavaScript para comprar.')
      await expect(notice).toBeVisible()
      await expect(buyButton(page)).toBeHidden()
    } finally {
      await context.close()
    }
  })

  test('cartão do catálogo sem "Adicionar"; o cartão segue levando ao produto', async ({
    browser,
    page,
  }) => {
    // Com JavaScript, o mesmo cartão tem o botão: a falta dele abaixo é o sem-JavaScript.
    await openCategory(page)
    await expect(
      card(page, YELLOW.title).getByRole('button', { name: 'Adicionar ao carrinho' }),
    ).toBeVisible()

    const { context, page: noScripts } = await openWithoutScripts(browser, CATEGORY_PATH)
    try {
      const yellow = card(noScripts, YELLOW.title)
      await expect(yellow).toBeVisible()
      await expect(yellow.getByRole('button', { name: 'Adicionar ao carrinho' })).toBeHidden()
      await expect(yellow.getByRole('link', { name: YELLOW.title, exact: true })).toHaveAttribute(
        'href',
        `/produto/${YELLOW.slug}`,
      )
    } finally {
      await context.close()
    }
  })

  test('/carrinho mostra o aviso, sem esqueleto nem "vazio"', async ({ browser }) => {
    const { context, page } = await openWithoutScripts(browser, CART_PATH)
    try {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seu carrinho')
      const notice = page.getByRole('main').locator('noscript > p')
      await expect(notice).toHaveText('Ative o JavaScript para ver o seu carrinho.')
      await expect(notice).toBeVisible()
      await expect(page.locator('[data-slot="cart-skeleton"]')).toBeHidden()
      await expect(page.getByText(EMPTY_TITLE)).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test('cabeçalho: o carrinho é link para /carrinho', async ({ browser }) => {
    const { context, page } = await openWithoutScripts(browser, `/produto/${YELLOW.slug}`)
    try {
      const header = page.getByRole('banner')
      await expect(header.getByRole('link', { name: 'Carrinho', exact: true })).toHaveAttribute(
        'href',
        CART_PATH,
      )
      await expect(header.getByRole('button', { name: /^Carrinho/ })).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})
