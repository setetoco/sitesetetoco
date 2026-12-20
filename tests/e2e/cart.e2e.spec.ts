import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { refreshDevCache, refreshPage, refreshProductPage } from '../helpers/devCache'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'

/**
 * Carrinho num navegador de verdade (spec docs/historico/superpowers/specs/2026-11-11-carrinho-design.md,
 * "A página `/carrinho`" e "Provas"), com o catálogo do e2e (tests/helpers/catalogFixtures.ts):
 * o 13 (Pequena R$ 32,90 com 5 em estoque, Grande esgotada) e as velas simples 02 e 03.
 *
 * No dev, o StrictMode faz o plugin apagar o carrinho de convidado ao montar a página
 * (Ruling 10): um `page.goto` ou recarregar perde o carrinho. Cada teste começa num
 * contexto novo (carrinho vazio), adiciona e só anda pela navegação do próprio site
 * (link do cartão, "Ver carrinho completo", link de categoria).
 *
 * Como em product.e2e.spec.ts: o `beforeAll` grava o que falta do catálogo e regrava
 * o cache do dev (a API local grava sem revalidar: a loja seguiria com a página
 * guardada); o `afterAll` apaga os carrinhos da rodada e o catálogo, e regrava. Partes: 12B (fluxos principais
 * e sem JavaScript, abaixo); a 12C (estoque baixado, contas, acessibilidade, barra do
 * celular) entra em `describe`s próprios no fim, com estes mesmos ajudantes.
 */
const base = STORE_URL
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
  // Os carrinhos (apontam para os produtos do e2e) e os clientes da rodada saem antes do catálogo.
  await deleteDocsCreatedSince(startedAt)
  await deleteCatalogFixtures(payload)
  await refreshDevCache(request)
  for (const { slug } of [GUIDE, YELLOW, BLUE]) {
    expect(await refreshProductPage(request, slug), slug).toBe(404)
  }
})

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
  await expect(page.locator('[data-slot="item-added"]')).toHaveText('Item adicionado ao carrinho.')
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
  // A adição termina (o painel já abriu por ela): com o painel aberto antes, o
  // clique não o fecha, e um Esc logo depois seria desfeito pela adição chegando.
  await expect(card(page, title).locator('[aria-busy="true"]')).toHaveCount(0)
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
 * Três linhas na página `/carrinho`, na ordem em que entram: 02, 03 (cartões) e o 13
 * (página do produto). Devolve a lista e os nomes na ordem da tela.
 */
async function threeLinesInCartPage(page: Page) {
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
  return { list, order }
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
    const { list, order } = await threeLinesInCartPage(page)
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

  test('"Desfazer" com resposta lenta (o aviso já saiu da tela): o foco vai ao item devolvido, e o "Remover" seguinte leva o foco à linha ao lado, não a um nome antigo', async ({
    page,
  }) => {
    const { list, order } = await threeLinesInCartPage(page)
    // "Item adicionado" não é toast (é a região do mini-carrinho): o de "removido" é o
    // único aviso do sonner na tela.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)

    // Remover a do meio: o foco vai ao nome da próxima (é o nome que o sonner guarda
    // quando o foco entra no aviso).
    await cartLine(list, BLUE.title)
      .getByRole('button', { name: `Remover ${BLUE.title}` })
      .click()
    await expect(list.getByRole('link', { name: GUIDE.title })).toBeFocused()
    const removed = page.getByText('Item removido do carrinho.')
    await expect(removed).toBeVisible()

    // Rede fraca: o pedido do "Desfazer" só segue depois de o aviso sair da tela.
    const undoRequest = '**/api/carts/*/add-item'
    await page.route(undoRequest, async (route) => {
      await expect(removed).toBeHidden()
      await route.continue()
    })
    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect(lineNames(list)).toHaveText(order)
    await expect(list.getByRole('link', { name: BLUE.title })).toBeFocused()
    await page.unroute(undoRequest)

    // Remover a primeira: o foco vai ao nome da próxima (a devolvida) e fica nele com
    // o aviso novo já na tela.
    await cartLine(list, YELLOW.title)
      .getByRole('button', { name: `Remover ${YELLOW.title}` })
      .click()
    await expect(lineNames(list)).toHaveText([BLUE.title, GUIDE.title])
    await expect(removed).toBeVisible()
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

  // O `Link` do Next chama `preventDefault()` em todo clique de navegação interna: o
  // painel fecha pelo estado do link (travado ou não), nunca pelo `defaultPrevented`.
  test('mini-carrinho: o nome do produto no painel abre o produto e fecha o painel', async ({
    page,
  }) => {
    await openCategory(page)
    await addOnCard(page, YELLOW.title, 1)
    await headerCart(page).click()
    const panel = miniCart(page)
    await expect(panel).toBeVisible()
    await panel.getByRole('link', { name: YELLOW.title }).click()

    await expect(page).toHaveURL(new RegExp(`/produto/${YELLOW.slug}`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(YELLOW.title)
    await expect(panel).toBeHidden()
    await expect(headerCart(page)).toHaveAttribute('aria-expanded', 'false')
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

// ---------------------------------------------------------------------------------------
// 12C: estoque baixado, produto despublicado, duas abas, cliques rápidos, cliente logado,
// acessibilidade e a barra do celular. Quem muda o banco (estoque, publicação) devolve o
// valor no próprio `finally` (o seed não regrava produto já gravado) e regrava o cache.
// ---------------------------------------------------------------------------------------

const MOBILE = { width: 320, height: 800 }
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const SMALL_SKU = GUIDE.variants!.find(({ option }) => option === SMALL)!.sku
const QUANTITY_FAILURE = 'Não foi possível mudar a quantidade. O estoque pode ter mudado.'
const LOCKED_REASON = 'Remova os itens indisponíveis ou ajuste a quantidade para continuar.'
const UNREADABLE = 'Produto indisponível'
const noRevalidate = { disableRevalidate: true }

const summary = (page: Page) => page.getByRole('complementary', { name: 'Resumo do pedido' })
const subtotalOf = (root: Locator) => root.locator('p').filter({ hasText: /^Subtotal/ })
const totalOf = (root: Locator) => root.locator('p').filter({ hasText: /^Total/ })
const mobileBar = (page: Page) => page.locator('[data-slot="cart-mobile-bar"]')
const toasts = (page: Page) => page.locator('[data-sonner-toast]')
const toastWith = (page: Page, text: string) => toasts(page).filter({ hasText: text })

/**
 * O único aviso na tela agora é o de `text` (o de erro): nenhum outro, de sucesso
 * ou não, saiu junto. Lê uma vez, sem esperar (esperando, um aviso de sucesso
 * que some sozinho em 4 s passaria); chamar depois de a tela assentar (o
 * carrinho lido de novo).
 */
async function expectOnlyToast(page: Page, text: string) {
  const shown = await toasts(page).allTextContents()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toContain(text)
}

/** Botão de um aviso ("Desfazer", "Fechar"): alvo de toque de 44 × 44 px no mínimo (Ruling 31). */
async function expectToastButtonTarget(button: Locator) {
  await expect(async () => {
    const box = (await button.boundingBox())!
    expect(box.width, 'largura').toBeGreaterThanOrEqual(44)
    expect(box.height, 'altura').toBeGreaterThanOrEqual(44)
  }).toPass()
}

/** Página inteira (cabeçalho, conteúdo e rodapé), WCAG 2.2 AA (como em product.e2e.spec.ts). */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

/**
 * Em 320 px: toque mínimo de 44 px na página inteira e sem rolagem lateral. Mede com os
 * avisos já fechados: o `<li>` do toast (focável) não é alvo de toque, os botões dele são
 * (Ruling 31), e enquanto entra ele mede 1×1.
 */
async function expectMobileFit(page: Page) {
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 })
  expect(await smallTouchTargets(page, 'body')).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    MOBILE.width,
  )
}

/**
 * "Finalizar compra" dentro de `root`, o visível (no resumo a partir de `lg`, na barra
 * abaixo; o mini-carrinho tem o dele): travado = botão `aria-disabled` com o motivo como
 * descrição, sem link; livre = o link para `/checkout/entrega`, sem o motivo.
 */
async function expectCheckoutLocked(root: Locator, locked: boolean) {
  const button = root.getByRole('button', { name: 'Finalizar compra' })
  const link = root.getByRole('link', { name: 'Finalizar compra' })
  if (locked) {
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await expect(button).toHaveAccessibleDescription(LOCKED_REASON)
    await expect(link).toHaveCount(0)
  } else {
    await expect(link).toHaveAttribute('href', '/checkout/entrega')
    await expect(button).toHaveCount(0)
    await expect(root.getByText(LOCKED_REASON)).toHaveCount(0)
  }
}

/** Tab até `target` (no máximo `max` vezes): prova que o teclado chega lá. */
async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error(`Tab não chegou ao controle em ${max} toques`)
}

/** O elemento em foco é `target` e o anel aparece (`:focus-visible`, foco pelo teclado). */
async function expectKeyboardFocus(target: Locator) {
  await expect(target).toBeFocused()
  expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true)
}

/** Id no banco de teste: produto pelo slug ou variação pelo sku. */
async function idOf(collection: 'products' | 'variants', key: string): Promise<number> {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection,
    where: collection === 'products' ? { slug: { equals: key } } : { sku: { equals: key } },
    depth: 0,
    limit: 1,
    pagination: false,
  })
  expect(docs[0], key).toBeDefined()
  return docs[0]!.id
}

/** Muda o estoque ou a publicação de um produto ou variação direto no banco (fora do Next). */
async function updateInDb(
  collection: 'products' | 'variants',
  id: number,
  data: { inventory?: number; _status?: 'draft' | 'published' },
) {
  const payload = await getPayload({ config })
  await payload.update({ collection, id, data, context: noRevalidate })
}

/**
 * Cliente (perfil `customer`) com um carrinho na conta, gravados pela API local, e já
 * logado neste contexto (o cookie do `POST /api/users/login` vale para a página). Os dois
 * saem no `afterAll` (`deleteDocsCreatedSince`).
 */
async function customerWithCart(
  page: Page,
  items: { product: number; variant?: number; quantity: number }[],
) {
  const payload = await getPayload({ config })
  const email = `e2e-carrinho-${Date.now()}@example.com`
  const password = 'senha-do-e2e-do-carrinho'
  const user = await payload.create({
    collection: 'users',
    data: { email, password, name: 'Cliente do e2e', roles: ['customer'] },
    context: noRevalidate,
  })
  await payload.create({
    collection: 'carts',
    data: { customer: user.id, items, currency: 'BRL' },
    context: noRevalidate,
  })
  const response = await page.request.post(`${base}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status()).toBe(200)
}

/** Quanto o carrinho da conta demora para chegar ao navegador (só a leitura `GET /api/carts/<id>`). */
const ACCOUNT_CART_DELAY_MS = 2_000
async function delayCartReads(page: Page) {
  await page.route(/\/api\/carts\/\d+(\?|$)/, async (route) => {
    if (route.request().method() === 'GET') {
      await new Promise((resolve) => setTimeout(resolve, ACCOUNT_CART_DELAY_MS))
    }
    await route.continue()
  })
}

test.describe('carrinho: estoque que mudou depois de adicionar', () => {
  test('linha acima do estoque: "Só N disponíveis", "−" funciona, fora do Subtotal, "Finalizar compra" travado (página, barra e mini-carrinho); de volta ao estoque, a barra também libera', async ({
    page,
    request,
  }) => {
    const variant = await idOf('variants', SMALL_SKU)
    const line = await guideInCartPage(page)
    for (let quantity = 2; quantity <= 4; quantity++) {
      await plus(line).click()
      await expectQuantity(line, GUIDE.title, quantity)
    }
    try {
      // O estoque cai para 2 no painel com 4 no carrinho: o "+" é recusado pelo servidor e
      // o estoque atual vem do carrinho lido de novo (da rota de estoque, se a leitura falhar).
      await updateInDb('variants', variant, { inventory: 2 })
      // O aviso de "adicionado" sai antes: depois do "+" recusado, o único aviso é o de erro.
      await expect(toasts(page)).toHaveCount(0, { timeout: 15_000 })
      await plus(line).click()
      await expect(page.getByText(QUANTITY_FAILURE)).toBeVisible()
      await expectQuantity(line, GUIDE.title, 4)
      const overStock = line.getByText(
        'Só 2 disponíveis. Diminua a quantidade para somar ao total.',
      )
      await expect(overStock).toBeVisible()
      await expectOnlyToast(page, QUANTITY_FAILURE)
      await expect(plus(line)).toHaveAttribute('aria-disabled', 'true')
      await expectCheckoutLocked(page.getByRole('main'), true)

      // "−" funciona acima do estoque; com 3 segue acima: trava e motivo continuam. A
      // contagem mostra o que está no carrinho; o Subtotal e o Total, só o que dá para
      // comprar agora (decisão do dono, 03/12/2026): a linha fica fora até caber.
      await minus(line).click()
      await expectQuantity(line, GUIDE.title, 3)
      await expect(overStock).toBeVisible()
      await expect(page.getByText(itemsLabel(3), { exact: true })).toBeVisible()
      await expect(subtotalOf(summary(page))).toHaveText('SubtotalR$ 0,00')
      await expect(totalOf(summary(page))).toHaveText('TotalR$ 0,00')
      // nada a pagar no Pix: a linha sai (decisão do dono, 07/12/2026)
      await expect(summary(page).getByText(/no Pix/)).toHaveCount(0)
      await expectCheckoutLocked(page.getByRole('main'), true)

      // Celular: a barra presa segue a mesma trava (o motivo é o do resumo).
      await page.setViewportSize(MOBILE)
      await expect(mobileBar(page)).toBeVisible()
      await expect(totalOf(mobileBar(page))).toHaveText('TotalR$ 0,00')
      await expectCheckoutLocked(mobileBar(page), true)
      // O "Fechar" do aviso de erro (que não some sozinho) é alvo de toque de 44 px.
      await expectToastButtonTarget(
        toastWith(page, QUANTITY_FAILURE).getByRole('button', { name: 'Fechar' }),
      )
      await expectCheckoutLocked(page.getByRole('main'), true)
      await page.setViewportSize(DESKTOP)

      // Mini-carrinho (em outra página da loja): a mesma linha e a mesma trava.
      await line.getByRole('link', { name: GUIDE.title }).click()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
      await headerCart(page).click()
      const panel = miniCart(page)
      const miniLine = cartLine(panel.getByRole('list', { name: 'Itens do carrinho' }), GUIDE.title)
      await expect(
        miniLine.getByText('Só 2 disponíveis. Diminua a quantidade para somar ao total.'),
      ).toBeVisible()
      await expect(subtotalOf(panel)).toHaveText('SubtotalR$ 0,00')
      await expectCheckoutLocked(panel, true)

      // Com 2 (o estoque), a linha volta ao normal, ao Subtotal (anunciado) e "Finalizar
      // compra" libera.
      await minus(miniLine).click()
      await expectQuantity(miniLine, GUIDE.title, 2)
      await expect(miniLine.getByText(/disponíveis\. Diminua/)).toHaveCount(0)
      await expect(plus(miniLine)).toHaveAttribute('aria-disabled', 'true')
      await expect(subtotalOf(panel)).toHaveText('SubtotalR$ 65,80')
      await expect(panel.locator('[data-slot="cart-subtotal-announcer"]')).toHaveText(
        'Subtotal: R$ 65,80',
      )
      await expectCheckoutLocked(panel, false)

      // De volta à página: o Subtotal e o Total com a linha.
      await panel.getByRole('link', { name: 'Ver carrinho completo' }).click()
      await expect(page).toHaveURL(`${base}${CART_PATH}`)
      await expect(subtotalOf(summary(page))).toHaveText('SubtotalR$ 65,80')
      await expect(totalOf(summary(page))).toHaveText('TotalR$ 65,80')
      await expectCheckoutLocked(page.getByRole('main'), false)
      // Celular: a barra presa sai do R$ 0,00 travado junto com o resumo, com o Total da linha
      // que voltou a caber e "Finalizar compra" livre.
      await page.setViewportSize(MOBILE)
      await expect(mobileBar(page)).toBeVisible()
      await expect(totalOf(mobileBar(page))).toHaveText('TotalR$ 65,80')
      await expectCheckoutLocked(mobileBar(page), false)
      await page.setViewportSize(DESKTOP)
    } finally {
      await updateInDb('variants', variant, { inventory: SMALL_STOCK })
      expect(await refreshProductPage(request, GUIDE.slug)).toBe(200)
    }
  })

  test('produto despublicado: "Produto indisponível" só com "Remover"; contagem e subtotal coerentes; axe em 1440 e 320 px', async ({
    page,
    request,
  }) => {
    const yellow = await idOf('products', YELLOW.slug)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openCategory(page)
    await addOnCard(page, YELLOW.title, 1)
    await addOnCard(page, BLUE.title, 2)
    await goToCartPage(page)
    const list = cartList(page)
    await plus(cartLine(list, YELLOW.title)).click()
    await expectQuantity(cartLine(list, YELLOW.title), YELLOW.title, 2)
    try {
      await updateInDb('products', yellow, { _status: 'draft' })
      // A próxima leitura do carrinho (depois de mudar a outra linha) traz o 02 só como id.
      const blue = cartLine(list, BLUE.title)
      await plus(blue).click()
      await expectQuantity(blue, BLUE.title, 2)

      const gone = list.getByRole('listitem').filter({ hasText: UNREADABLE })
      await expect(gone).toHaveCount(1)
      await expect(lineNames(list)).toHaveText([UNREADABLE, BLUE.title])
      await expect(gone.getByRole('button', { name: `Remover ${UNREADABLE}` })).toBeVisible()
      await expect(gone.getByRole('group')).toHaveCount(0)
      await expect(gone.getByRole('link')).toHaveCount(0)
      await expect(gone.getByText(/R\$/)).toHaveCount(0)
      // A contagem soma tudo o que está no carrinho; o subtotal, só o que está à venda.
      await expect(page.getByText(itemsLabel(4), { exact: true })).toBeVisible()
      await expect(subtotalOf(summary(page))).toHaveText('SubtotalR$ 45,80')
      await expectCheckoutLocked(page.getByRole('main'), true)

      await expectNoAxeViolations(page)
      await page.setViewportSize(MOBILE)
      await expectNoAxeViolations(page)
      await expectMobileFit(page)
      await page.setViewportSize(DESKTOP)

      await gone.getByRole('button', { name: `Remover ${UNREADABLE}` }).click()
      await expect(lineNames(list)).toHaveText([BLUE.title])
      await expect(page.getByText(itemsLabel(2), { exact: true })).toBeVisible()
      await expect(subtotalOf(summary(page))).toHaveText('SubtotalR$ 45,80')
      await expectCheckoutLocked(page.getByRole('main'), false)
    } finally {
      await updateInDb('products', yellow, { _status: 'published' })
      await refreshDevCache(request)
      expect(await refreshProductPage(request, YELLOW.slug)).toBe(200)
      expect(await refreshPage(request, CATEGORY_PATH)).toBe(200)
    }
  })

  test('duas abas (estoque 2): a aba A põe 2, a B tenta mais 1 → aviso de falha e o limite certo, sem sucesso', async ({
    page,
    request,
  }) => {
    const yellow = await idOf('products', YELLOW.slug)
    try {
      await updateInDb('products', yellow, { inventory: 2 })
      expect(await refreshProductPage(request, YELLOW.slug)).toBe(200)
      // Aba A: 1 unidade (o carrinho nasce e a chave dele fica no `localStorage` do contexto).
      await openProduct(page, YELLOW, '')
      await addOnProductPage(page, 1)

      // Aba B, no mesmo contexto: abre `/carrinho` e lê o mesmo carrinho (1 unidade).
      const tabB = await page.context().newPage()
      await tabB.goto(`${base}${CART_PATH}`)
      const lineB = cartLine(cartList(tabB), YELLOW.title)
      await expectQuantity(lineB, YELLOW.title, 1)
      await expectHydrated(plus(lineB))

      // A aba A põe a 2ª (todo o estoque); a B não sabe.
      await addOnProductPage(page, 2)

      await plus(lineB).click()
      await expect(tabB.getByText(QUANTITY_FAILURE)).toBeVisible()
      // O limite certo: a B relê o carrinho e mostra a quantidade real (2, todo o estoque).
      await expectQuantity(lineB, YELLOW.title, 2)
      // A B não adicionou nada: o único aviso dela é o de erro.
      await expectOnlyToast(tabB, QUANTITY_FAILURE)
      await expect(plus(lineB)).toHaveAttribute('aria-disabled', 'true')
      await expect(plus(lineB)).toHaveAccessibleDescription('Máximo disponível: 2')
      await expect(lineB.getByText('Máximo disponível: 2')).toBeVisible()
    } finally {
      await updateInDb('products', yellow, { inventory: YELLOW.inventory })
      expect(await refreshProductPage(request, YELLOW.slug)).toBe(200)
    }
  })

  test('cliques rápidos em "+": um pedido por vez e a quantidade final certa (na tela e no banco)', async ({
    page,
  }) => {
    const line = await guideInCartPage(page)
    const updates: string[] = []
    let inFlight = 0
    let mostInFlight = 0
    const isUpdate = (url: string) => /\/api\/carts\/\d+\/update-item/.test(url)
    page.on('request', (req) => {
      if (!isUpdate(req.url())) return
      updates.push(req.url())
      inFlight++
      mostInFlight = Math.max(mostInFlight, inFlight)
    })
    const done = (req: { url: () => string }) => {
      if (isUpdate(req.url())) inFlight--
    }
    page.on('requestfinished', done)
    page.on('requestfailed', done)

    // Três cliques no mesmo instante (antes de o React redesenhar o "+" ocupado).
    await plus(line).evaluate((button: HTMLElement) => {
      button.click()
      button.click()
      button.click()
    })
    await expectQuantity(line, GUIDE.title, 4)
    await expect(plus(line)).not.toHaveAttribute('aria-disabled')
    expect(updates).toHaveLength(3)
    expect(mostInFlight, 'pedidos ao mesmo tempo').toBe(1)

    const cartId = Number(/\/api\/carts\/(\d+)\//.exec(updates[0]!)![1])
    const payload = await getPayload({ config })
    const cart = await payload.findByID({ collection: 'carts', id: cartId, depth: 0 })
    expect(cart.items?.map(({ quantity }) => quantity)).toEqual([4])
  })
})

test.describe('carrinho: cliente logado', () => {
  test('abre /carrinho direto: esqueleto até o carrinho da conta chegar, nunca "vazio"', async ({
    page,
  }) => {
    await customerWithCart(page, [{ product: await idOf('products', YELLOW.slug), quantity: 2 }])
    await recordEmptyCart(page)
    await delayCartReads(page)
    await page.setViewportSize(DESKTOP)
    await page.goto(`${base}${CART_PATH}`)

    await expect(page.locator('[data-slot="cart-skeleton"]')).toBeVisible()
    const line = cartLine(cartList(page), YELLOW.title)
    await expectQuantity(line, YELLOW.title, 2)
    await expect(page.getByText(itemsLabel(2), { exact: true })).toBeVisible()
    await expect(page.locator('[data-slot="cart-skeleton"]')).toHaveCount(0)
    expect(await emptyCartSeen(page), '"vazio" apareceu antes do carrinho da conta').toBe(false)
  })

  test('em 1440×900 o esqueleto do resumo tem a altura do resumo pronto', async ({ page }) => {
    await customerWithCart(page, [{ product: await idOf('products', YELLOW.slug), quantity: 2 }])
    await delayCartReads(page)
    await page.setViewportSize(DESKTOP)
    await page.goto(`${base}${CART_PATH}`)

    // O esqueleto: a lista (`ul`) e o resumo (`div`), lado a lado na grade.
    const skeleton = page.locator('[data-slot="cart-skeleton"] > div > div')
    await expect(skeleton).toBeVisible()
    const before = (await skeleton.boundingBox())!
    await expectCheckoutLocked(summary(page), false)
    const after = (await summary(page).boundingBox())!
    test.info().annotations.push({
      type: 'altura do resumo',
      description: `esqueleto ${before.height} px, pronto ${after.height} px`,
    })
    expect(Math.abs(after.height - before.height), 'altura').toBeLessThanOrEqual(1)
    expect(Math.abs(after.y - before.y), 'topo').toBeLessThanOrEqual(1)
  })
})

/** O 02 (1) e o 03 (2) no carrinho, pelos cartões, e a página `/carrinho` aberta. */
async function twoLinesInCartPage(page: Page) {
  await openCategory(page)
  await addOnCard(page, YELLOW.title, 1)
  await addOnCard(page, BLUE.title, 2)
  await goToCartPage(page)
  const blue = cartLine(cartList(page), BLUE.title)
  await plus(blue).click()
  await expectQuantity(blue, BLUE.title, 2)
}

test.describe('carrinho: acessibilidade', () => {
  test('com itens: axe em 1440 e 320 px; em 320 px, toque ≥ 44 px e sem rolagem lateral', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await twoLinesInCartPage(page)
    // O link do cabeçalho diz a contagem que mostra (WCAG 2.5.3) e que esta é a página.
    const headerLink = page.getByRole('banner').getByRole('link', { name: /^Carrinho/ })
    await expect(headerLink).toHaveAccessibleName('Carrinho, 3 itens, você está nesta página')
    await expect(headerLink).toHaveAttribute('aria-current', 'page')
    await expectNoAxeViolations(page)
    await page.setViewportSize(MOBILE)
    await expectNoAxeViolations(page)
    await expectMobileFit(page)
  })

  test('vazio: axe em 1440 e 320 px; em 320 px, toque ≥ 44 px e sem rolagem lateral', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(DESKTOP)
    await page.goto(`${base}${CART_PATH}`)
    await expect(page.getByRole('main').getByRole('heading', { name: EMPTY_TITLE })).toBeVisible()
    await expect(
      page.getByRole('banner').getByRole('link', { name: /^Carrinho/ }),
    ).toHaveAccessibleName('Carrinho, você está nesta página')
    await expectNoAxeViolations(page)
    await page.setViewportSize(MOBILE)
    await expectNoAxeViolations(page)
    await expectMobileFit(page)
  })

  test('teclado: nome, "Remover", "−", "+", o CEP, "Calcular", "Finalizar compra" e "Continuar comprando", na ordem; Enter e Espaço mudam a quantidade', async ({
    page,
  }) => {
    const line = await guideInCartPage(page)
    const name = line.getByRole('link', { name: GUIDE.title })
    const remove = line.getByRole('button', { name: `Remover ${GUIDE.title}` })
    // Entra pela ordem da página, desde o topo.
    await page.locator('body').focus()
    await tabTo(page, name)
    await expectKeyboardFocus(name)

    await page.keyboard.press('Tab')
    await expectKeyboardFocus(remove)
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(minus(line))
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(plus(line))

    // Enter e Espaço no "+": a quantidade sobe e o foco fica no mesmo botão.
    await page.keyboard.press('Enter')
    await expectQuantity(line, GUIDE.title, 2)
    await expectKeyboardFocus(plus(line))
    await page.keyboard.press('Space')
    await expectQuantity(line, GUIDE.title, 3)
    await expectKeyboardFocus(plus(line))
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Enter')
    await expectQuantity(line, GUIDE.title, 2)
    await expectKeyboardFocus(minus(line))

    await page.keyboard.press('Tab')
    await expectKeyboardFocus(plus(line))
    // O módulo "Calcular entrega" fica no resumo, antes do "Finalizar compra" (carrinho.html).
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(summary(page).getByRole('textbox', { name: 'Calcular entrega' }))
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(summary(page).getByRole('button', { name: 'Calcular' }))
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(summary(page).getByRole('link', { name: 'Finalizar compra' }))
    await page.keyboard.press('Tab')
    await expectKeyboardFocus(summary(page).getByRole('link', { name: 'Continuar comprando' }))

    // "Remover" pelo teclado: o carrinho fica vazio e o foco vai ao título.
    await remove.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main').getByRole('heading', { name: EMPTY_TITLE })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Seu carrinho' })).toBeFocused()
  })
})

/** `inner` (com o anel de foco, 4 px para fora) cabe inteiro em `outer`. */
type Box = { top: number; bottom: number }
const boxOf = async (target: Locator): Promise<Box> => {
  const { y, height } = (await target.boundingBox())!
  return { top: y, bottom: y + height }
}
function expectRingInside(inner: Box, outer: Box, label: string) {
  const RING = 4
  expect(inner.top - RING, `${label}: topo`).toBeGreaterThanOrEqual(outer.top - 0.5)
  expect(inner.bottom + RING, `${label}: base`).toBeLessThanOrEqual(outer.bottom + 0.5)
}

test.describe('carrinho: resumo preso a partir de lg', () => {
  test('preso abaixo do cabeçalho; numa tela baixa rola por dentro e o foco fica à vista com o anel', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await twoLinesInCartPage(page)
    const aside = summary(page)
    const style = () =>
      aside.evaluate((el) => {
        const { position, top, maxHeight } = getComputedStyle(el)
        return { position, top: parseFloat(top), maxHeight: parseFloat(maxHeight) }
      })
    // A faixa presa do cabeçalho a partir de lg: linha principal (76) + menu de categorias (46).
    const STUCK_HEADER = 76 + 46

    // Abaixo de lg o resumo fica embaixo da lista, sem prender.
    await page.setViewportSize({ width: 1023, height: DESKTOP.height })
    expect((await style()).position).toBe('static')

    // 1440 × 900: preso 16 px abaixo do cabeçalho, inteiro na tela, sem rolagem própria.
    await page.setViewportSize(DESKTOP)
    expect(await style()).toEqual({
      position: 'sticky',
      top: STUCK_HEADER + 16,
      maxHeight: DESKTOP.height - STUCK_HEADER - 32,
    })
    expect(await aside.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)

    // Tela baixa (zoom, notebook): preso, o resumo nunca passa da tela; rola por dentro.
    const LOW = { width: 1280, height: 420 }
    await page.setViewportSize(LOW)
    // O `dvh` acompanha a tela nova no quadro seguinte.
    await expect.poll(async () => (await style()).maxHeight).toBe(LOW.height - STUCK_HEADER - 32)
    const low = await style()
    const lowBox = await boxOf(aside)
    expect(low.top + lowBox.bottom - lowBox.top, 'preso, a base fica na tela').toBeLessThanOrEqual(
      LOW.height - 16,
    )
    expect(await aside.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    // Onde o cabeçalho acaba agora (a barra de avisos rola com a página; a linha principal fica).
    const headerBottom = async () => (await boxOf(page.getByRole('banner'))).bottom

    // Pelo Tab, cada controle do resumo entra na tela com o anel inteiro, dentro do resumo.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('body').focus()
    for (const control of [
      aside.getByRole('link', { name: 'Finalizar compra' }),
      aside.getByRole('link', { name: 'Continuar comprando' }),
    ]) {
      await tabTo(page, control)
      await expectKeyboardFocus(control)
      const name = (await control.textContent())!
      const visible = await boxOf(aside)
      expectRingInside(await boxOf(control), visible, name)
      expectRingInside(
        await boxOf(control),
        { top: await headerBottom(), bottom: LOW.height },
        name,
      )
    }
  })
})

/**
 * Codex 9B, item 2: o painel do mini-carrinho abre abaixo do botão do cabeçalho. Com um
 * carrinho que não cabe no que sobra da tela, ele passava dela: as últimas linhas e os
 * links "Finalizar compra" e "Ver carrinho completo" ficavam fora de alcance.
 */
test.describe('mini-carrinho: o painel nunca passa da tela', () => {
  test('carrinho que não cabe (320 × 568 e 1280 × 420): o painel rola por dentro e, pelo Tab, cada controle das linhas e os dois links ficam inteiros na tela, com o anel', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openCategory(page)
    await addOnCard(page, YELLOW.title, 1)
    await addOnCard(page, BLUE.title, 2)
    const panel = miniCart(page)
    const list = panel.getByRole('list', { name: 'Itens do carrinho' })
    const scrolls = () => panel.evaluate((el) => el.scrollHeight > el.clientHeight)
    const maxHeight = () => panel.evaluate((el) => parseFloat(getComputedStyle(el).maxHeight))
    /** O que está por cima do meio do controle é ele mesmo (nada o cobre). */
    const onTop = (control: Locator) =>
      control.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(left + width / 2, top + height / 2))
      })
    /** Abre pelo clique com a página no topo: a barra de avisos à vista é o pior caso. */
    async function openPanelAt(screen: { width: number; height: number }) {
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await page.setViewportSize(screen)
      await page.evaluate(() => window.scrollTo(0, 0))
      await headerCart(page).click()
      await expect(panel).toBeVisible()
    }
    // Acima do painel: a barra de avisos (38) e a linha principal do cabeçalho (60; 76 a partir de lg).
    const ABOVE = { mobile: 38 + 60, desktop: 38 + 76 }

    // 1440 × 900: o carrinho cabe; o painel fica como no protótipo, sem rolagem própria.
    await openPanelAt(DESKTOP)
    expect(await maxHeight()).toBe(DESKTOP.height - ABOVE.desktop - 16)
    expect(await scrolls()).toBe(false)

    for (const { screen, above } of [
      { screen: { width: 320, height: 568 }, above: ABOVE.mobile },
      { screen: { width: 1280, height: 420 }, above: ABOVE.desktop },
    ]) {
      const size = `${screen.width} × ${screen.height}`
      await openPanelAt(screen)
      // O `dvh` acompanha a tela nova no quadro seguinte.
      await expect.poll(maxHeight, size).toBe(screen.height - above - 16)
      expect(await scrolls(), `${size}: rola por dentro`).toBe(true)
      expect(
        await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
        `${size}: sem rolagem lateral no painel`,
      ).toBe(true)
      const frame = await boxOf(panel)
      expect(frame.top, `${size}: topo do painel`).toBeGreaterThanOrEqual(0)
      expect(frame.bottom, `${size}: base do painel`).toBeLessThanOrEqual(screen.height)
      // O que a rolagem mostra: o painel sem a borda de 1 px.
      const shown = { top: frame.top + 1, bottom: frame.bottom - 1 }

      // Do botão do carrinho, o Tab passa por tudo, na ordem; cada um entra na tela com o anel inteiro.
      const controls = [
        ...[YELLOW.title, BLUE.title].flatMap((title) => {
          const line = cartLine(list, title)
          return [
            line.getByRole('link', { name: title }),
            line.getByRole('button', { name: `Remover ${title}` }),
            minus(line),
            plus(line),
          ]
        }),
        panel.getByRole('link', { name: 'Finalizar compra' }),
        panel.getByRole('link', { name: 'Ver carrinho completo' }),
      ]
      await expect(headerCart(page)).toBeFocused()
      for (const [index, control] of controls.entries()) {
        await page.keyboard.press('Tab')
        await expectKeyboardFocus(control)
        expectRingInside(await boxOf(control), shown, `${size}, controle ${index + 1}`)
        expect(await onTop(control), `${size}, controle ${index + 1}: nada por cima`).toBe(true)
      }
    }
  })
})

test.describe('carrinho: barra do celular', () => {
  test('só abaixo de lg; o rodapé, o toast e o foco nunca ficam atrás dela', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await twoLinesInCartPage(page)
    const bar = mobileBar(page)

    // A partir de `lg` (1024 px) não há barra; o dourado é o do resumo.
    for (const width of [DESKTOP.width, 1024]) {
      await page.setViewportSize({ width, height: DESKTOP.height })
      await expect(bar, `${width} px`).toBeHidden()
      await expect(summary(page).getByRole('link', { name: 'Finalizar compra' })).toBeVisible()
    }
    // Abaixo: a barra, com o Total e o único "Finalizar compra" visível.
    for (const viewport of [{ width: 1023, height: DESKTOP.height }, MOBILE]) {
      await page.setViewportSize(viewport)
      await expect(bar, `${viewport.width} px`).toBeVisible()
      await expect(bar.getByText('Total')).toBeVisible()
      await expect(bar.getByText('R$ 67,70')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Finalizar compra' })).toHaveCount(1)
      await expect(bar.getByRole('link', { name: 'Finalizar compra' })).toBeVisible()
    }
    const barTop = async () => (await bar.boundingBox())!.y

    // O fim da página (rodapé) fica acima da barra.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(async () => {
      const footer = (await page.getByRole('contentinfo').boundingBox())!
      expect(footer.y + footer.height).toBeLessThanOrEqual((await barTop()) + 0.5)
    }).toPass()

    // Todo elemento que recebe o foco pelo Tab fica fora de baixo da barra: a volta
    // começa no 1º ponto do Tab (o "Ir para o conteúdo") e vai até o fim da página.
    await page.evaluate(() => window.scrollTo(0, 0))
    const skipLink = page.getByRole('link', { name: 'Ir para o conteúdo' })
    await skipLink.focus()
    await expect(skipLink).toBeFocused()
    const visited: string[] = []
    const hidden: string[] = []
    let reachedEnd = false
    for (let i = 0; i < 150; i++) {
      const where = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return null
        const inBar = !!el.closest('[data-slot="cart-mobile-bar"]')
        const rect = el.getBoundingClientRect()
        const label = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''
        return { inBar, bottom: rect.bottom, label: inBar ? `barra: ${label}` : label }
      })
      if (!where) {
        reachedEnd = true
        break
      }
      visited.push(where.label)
      if (!where.inBar && where.bottom > (await barTop()) + 0.5) hidden.push(where.label)
      await page.keyboard.press('Tab')
    }
    expect(reachedEnd, `o Tab chegou ao fim da página: ${visited.join(' › ')}`).toBe(true)
    // A volta passou pelas linhas, pelo resumo e pela barra, nessa ordem.
    const milestones = [
      'Ir para o conteúdo',
      `Remover ${YELLOW.title}`,
      `Remover ${BLUE.title}`,
      'Continuar comprando',
      'barra: Finalizar compra',
    ]
    const at = milestones.map((label) => visited.indexOf(label))
    expect(at, visited.join(' › ')).toEqual([...at].sort((a, b) => a - b))
    expect(at, visited.join(' › ')).not.toContain(-1)
    expect(visited[0]).toBe('Ir para o conteúdo')
    expect(hidden, 'focados atrás da barra').toEqual([])

    // O toast sobe acima da barra.
    await page.evaluate(() => window.scrollTo(0, 0))
    await cartLine(cartList(page), YELLOW.title)
      .getByRole('button', { name: `Remover ${YELLOW.title}` })
      .click()
    const removed = toastWith(page, 'Item removido do carrinho.')
    await expect(removed).toBeVisible()
    await expect(async () => {
      const box = (await removed.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual((await barTop()) + 0.5)
    }).toPass()
    // O "Desfazer" é alvo de toque de 44 px.
    await expectToastButtonTarget(removed.getByRole('button', { name: 'Desfazer' }))

    // Sem itens, a barra some.
    await cartLine(cartList(page), BLUE.title)
      .getByRole('button', { name: `Remover ${BLUE.title}` })
      .click()
    await expect(page.getByRole('main').getByRole('heading', { name: EMPTY_TITLE })).toBeVisible()
    await expect(bar).toHaveCount(0)
  })
})
