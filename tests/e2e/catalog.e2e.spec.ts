import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Catálogo num navegador de verdade: a categoria do e2e (14 publicados e 1
 * rascunho, tests/helpers/catalogFixtures.ts), gravada pelo `webServer` antes
 * do `pnpm dev`. No fim, as linhas do e2e saem do banco e uma requisição
 * `no-cache` regrava o cache do dev (catálogo e menu) sem elas: no dev o Next
 * ignora o cache de dados nesse caso e grava o resultado novo
 * (next/dist/server/lib/incremental-cache), e os outros testes não veem a
 * categoria. Se uma 2ª tentativa achar o banco já limpo, o `beforeAll` grava
 * de novo e regrava o cache. O `afterAll` fica por causa desse cache; a limpeza
 * do banco em qualquer rodada (`--grep`, abortada, depois dos retries) é do
 * `globalTeardown` (tests/helpers/globalTeardown.ts).
 */
const base = 'http://localhost:3000'
const PATH = `/categoria/${FIXTURE_CATEGORY.slug}`
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 320, height: 800 }
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const PUBLISHED = FIXTURE_PRODUCTS.filter((item) => !item.draft)
const DRAFT = FIXTURE_PRODUCTS.find((item) => item.draft)!
const OGUM = PUBLISHED.filter((item) => item.orixa === 'ogum')
/** Esgotado no fim; depois o menor "a partir de" (com variação, a mais barata). */
const fromCents = (item: (typeof PUBLISHED)[number]) =>
  Math.min(item.cents, ...(item.variants ?? []).map(({ cents }) => cents))
const soldOut = (item: (typeof PUBLISHED)[number]) =>
  item.variants ? !item.variants.some(({ inventory }) => inventory > 0) : item.inventory === 0
/** "Relevância" sem busca: esgotado no fim, depois os mais novos (criados por último). */
const byNewest = (items: typeof PUBLISHED) =>
  [...items]
    .reverse()
    .sort((a, b) => Number(soldOut(a)) - Number(soldOut(b)))
    .map(({ title }) => title)
const BY_LOWEST_PRICE = [...PUBLISHED]
  .sort((a, b) => Number(soldOut(a)) - Number(soldOut(b)) || fromCents(a) - fromCents(b))
  .map(({ title }) => title)

let categoryId: number

/** Regrava o cache do dev (catálogo, categorias do menu) com o que está no banco. */
async function refreshDevCache(request: APIRequestContext) {
  const response = await request.get(`${base}/shop`, { headers: { 'cache-control': 'no-cache' } })
  expect(response.status()).toBe(200)
  return response.text()
}

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  const { docs } = await payload.find({
    collection: 'categories',
    where: { slug: { equals: FIXTURE_CATEGORY.slug } },
    depth: 0,
    limit: 1,
  })
  categoryId = docs[0]!.id
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  await deleteCatalogFixtures(payload)
  const html = await refreshDevCache(request)
  expect(html, 'cache do dev regravado sem a categoria do e2e').not.toContain(
    FIXTURE_CATEGORY.title,
  )
})

async function open(page: Page, viewport: { width: number; height: number }, query = '') {
  await page.setViewportSize(viewport)
  // Espera a hidratação: antes dela os controles ainda não respondem.
  await page.goto(`${base}${PATH}${query}`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIXTURE_CATEGORY.title)
}

const results = (page: Page) => page.locator('#resultados')
const countStatus = (page: Page) => results(page).getByRole('status')
const cardNames = (page: Page) => results(page).getByRole('heading', { level: 3 })
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Filtros de produtos' })

/** Tab até `target` (no máximo `max` vezes): prova que o teclado chega lá. */
async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error(`Tab não chegou ao controle em ${max} toques`)
}

/** Anel de foco desenhado: contorno com estilo e largura (computados). */
const focusRing = (target: Locator) =>
  target.evaluate((el) => {
    const style = getComputedStyle(el)
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) }
  })

async function expectVisibleFocusRing(target: Locator) {
  await expect(target).toBeFocused()
  const ring = await focusRing(target)
  expect(ring.style).not.toBe('none')
  expect(ring.width).toBeGreaterThan(0)
}

/** Página inteira (cabeçalho, conteúdo e rodapé), WCAG 2.2 AA. */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

test.describe('catálogo em 1440 px', () => {
  test('filtrar Linha pelo teclado: endereço e contagem na mesma região viva', async ({ page }) => {
    await open(page, DESKTOP)
    const status = countStatus(page)
    await expect(status).toHaveText(`${PUBLISHED.length} produtos`)
    // Marca o elemento: se a região fosse montada de novo, a marca sumiria (e o leitor
    // de tela não anunciaria a contagem nova).
    await status.evaluate((el) => el.setAttribute('data-e2e-mesma-regiao', ''))

    const ogum = sidebar(page).getByRole('checkbox', { name: /^Ogum\b/ })
    await tabTo(page, ogum)
    await page.keyboard.press('Space')

    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum`)
    await expect(status).toHaveText(`${OGUM.length} produtos`)
    await expect(status).toHaveAttribute('data-e2e-mesma-regiao', '')
    // o rascunho também é de Ogum: nunca aparece nem conta
    await expect(cardNames(page)).toHaveText(byNewest(OGUM))
  })

  test('dois cliques seguidos: uma navegação e uma entrada no histórico', async ({ page }) => {
    await open(page, DESKTOP)
    const before = await page.evaluate(() => history.length)
    const navigations: string[] = []
    page.on('request', (request) => {
      const headers = request.headers()
      if (headers.rsc === '1' && !headers['next-router-prefetch']) navigations.push(request.url())
    })

    await sidebar(page)
      .getByRole('checkbox', { name: /^Ogum\b/ })
      .click()
    await sidebar(page)
      .getByRole('checkbox', { name: /^Oxum\b/ })
      .click()

    // os dois juntos, na ordem do cadastro dos Orixás
    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum&linha=oxum`)
    await expect(countStatus(page)).toHaveText(
      `${PUBLISHED.filter((item) => ['ogum', 'oxum'].includes(item.orixa)).length} produtos`,
    )
    expect(navigations).toHaveLength(1)
    expect(await page.evaluate(() => history.length)).toBe(before + 1)

    await page.goBack()
    await expect(page).toHaveURL(`${base}${PATH}`)
    await expect(countStatus(page)).toHaveText(`${PUBLISHED.length} produtos`)
  })

  test('"voltar" do navegador volta ao filtro anterior', async ({ page }) => {
    await open(page, DESKTOP, '?linha=ogum')
    const oxum = sidebar(page).getByRole('checkbox', { name: /^Oxum\b/ })
    await oxum.click()
    await expect(page).toHaveURL(/linha=oxum/)

    await page.goBack()
    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum`)
    await expect(countStatus(page)).toHaveText(`${OGUM.length} produtos`)
    await expect(oxum).not.toBeChecked()
    await expect(sidebar(page).getByRole('checkbox', { name: /^Ogum\b/ })).toBeChecked()
  })

  test('ordenar "Menor preço" e ir à página 2 pelo teclado; rascunho nunca aparece', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    const sort = page.getByRole('combobox', { name: 'Ordenar por' })
    await tabTo(page, sort)
    await page.keyboard.press('Enter')
    const option = page.getByRole('option', { name: 'Menor preço' })
    await expect(option).toBeVisible()
    for (let i = 0; i < 5 && !(await option.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press('ArrowDown')
    }
    await expect(option).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(`${base}${PATH}?ordem=menor-preco`)
    await expect(cardNames(page)).toHaveText(BY_LOWEST_PRICE.slice(0, 12))
    expect(BY_LOWEST_PRICE[0]).toBe('Vela de teste vermelha')

    const pageTwo = page.getByRole('navigation', { name: 'Paginação' }).getByRole('link', {
      name: '2',
      exact: true,
    })
    await tabTo(page, pageTwo)
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(`${base}${PATH}?ordem=menor-preco&pagina=2`)
    // o esgotado (o mais barato de todos) fica no fim
    await expect(cardNames(page)).toHaveText(BY_LOWEST_PRICE.slice(12))
    // trocar de página leva o foco à seção dos resultados, com o anel visível
    await expectVisibleFocusRing(results(page))

    // as duas páginas juntas são os 14 publicados: o rascunho (o mais barato) não entra
    expect(BY_LOWEST_PRICE).toHaveLength(PUBLISHED.length)
    expect(BY_LOWEST_PRICE).not.toContain(DRAFT.title)
    await expect(page.locator(`a[href="/products/${DRAFT.slug}"]`)).toHaveCount(0)
  })

  test('rádio do Preço: teclado chega, foco visível e alvo de 44 px', async ({ page }) => {
    await open(page, DESKTOP)
    const prices = sidebar(page).getByRole('group', { name: 'Preço' })
    const any = prices.getByRole('radio', { name: 'Qualquer preço' })
    // Num grupo de rádios, o Tab entra pelo marcado e as setas escolhem.
    await tabTo(page, any)
    await expectVisibleFocusRing(any)

    await page.keyboard.press('ArrowDown')
    const upTo50 = prices.getByRole('radio', { name: /^Até R\$ 50\b/ })
    await expect(upTo50).toBeChecked()
    await expectVisibleFocusRing(upTo50)
    await expect(page).toHaveURL(`${base}${PATH}?preco=ate-50`)
    await expect(countStatus(page)).toHaveText(
      `${PUBLISHED.filter((item) => fromCents(item) <= 5000).length} produtos`,
    )

    expect(await smallTouchTargets(page, '[aria-label="Filtros de produtos"]')).toEqual([])
  })

  test('link antigo /shop?category=<id> cai na categoria, com os outros parâmetros', async ({
    page,
  }) => {
    await page.goto(`${base}/shop?category=${categoryId}&linha=ogum`)
    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(FIXTURE_CATEGORY.title)
  })

  // O link ativado some com a navegação e o Next não move o foco: sem isso, o foco cairia no body.
  test('remover um chip pelo teclado: o foco vai à seção dos resultados, com o anel', async ({
    page,
  }) => {
    await open(page, DESKTOP, '?linha=ogum&linha=oxum')
    const chip = page.getByRole('link', { name: 'Remover filtro Ogum' })
    await tabTo(page, chip)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`${base}${PATH}?linha=oxum`)
    await expect(page.getByRole('link', { name: 'Remover filtro Ogum' })).toHaveCount(0)
    await expectVisibleFocusRing(results(page))
  })

  // Safari e Firefox do Mac não focam botão no clique: a caixa (um `button`)
  // deixa o foco no body. Emulado no Chromium tirando o foco logo após o clique.
  test('clique na caixa sem o foco ficar nela (Safari): a página não pula nem foca os resultados', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    await page.evaluate(() => window.scrollTo(0, 0))
    const ogum = sidebar(page).getByRole('checkbox', { name: /^Ogum\b/ })
    await ogum.click()
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum`)
    await expect(countStatus(page)).toHaveText(`${OGUM.length} produtos`)
    await expect(ogum).toBeChecked()
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await expect(results(page)).not.toHaveAttribute('tabindex')
  })

  test('axe sem violações, com filtro ativo (chips)', async ({ page }) => {
    await open(page, DESKTOP, '?linha=ogum')
    await expect(page.getByRole('list', { name: 'Filtros ativos' })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test('toque mínimo de 44 px em todo elemento clicável', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, DESKTOP, '?linha=ogum')
    expect(await smallTouchTargets(page, 'body')).toEqual([])
  })
})

test.describe('catálogo em 320 px', () => {
  test('gaveta: marcar mostra "Ver N produtos", Esc fecha sem aplicar', async ({ page }) => {
    await open(page, MOBILE)
    const button = page.getByRole('button', { name: 'Filtrar' })
    await button.click()
    const drawer = page.getByRole('dialog', { name: 'Filtrar' })
    await expect(drawer).toBeVisible()

    await drawer.getByRole('checkbox', { name: /^Ogum\b/ }).click()
    await expect(drawer.getByRole('button', { name: `Ver ${OGUM.length} produtos` })).toBeVisible()
    await page.keyboard.press('Escape')

    await expect(drawer).toBeHidden()
    await expect(page).toHaveURL(`${base}${PATH}`)
    await expect(countStatus(page)).toHaveText(`${PUBLISHED.length} produtos`)
    await expect(button).toBeFocused()

    // Reabrir parte do endereço: o rascunho descartado não volta.
    await button.click()
    await expect(drawer.getByRole('checkbox', { name: /^Ogum\b/ })).not.toBeChecked()
  })

  test('gaveta: "Ver N produtos" aplica e leva o foco aos resultados', async ({ page }) => {
    await open(page, MOBILE)
    await page.getByRole('button', { name: 'Filtrar' }).click()
    const drawer = page.getByRole('dialog', { name: 'Filtrar' })
    await drawer.getByRole('checkbox', { name: /^Ogum\b/ }).click()
    await drawer.getByRole('button', { name: `Ver ${OGUM.length} produtos` }).click()

    await expect(drawer).toBeHidden()
    await expect(page).toHaveURL(`${base}${PATH}?linha=ogum`)
    await expect(countStatus(page)).toHaveText(`${OGUM.length} produtos`)
    await expectVisibleFocusRing(results(page))
    await expect(page.getByRole('button', { name: 'Filtrar, 1 filtro ativo' })).toBeVisible()
  })

  test('axe sem violações e sem rolagem lateral', async ({ page }) => {
    await open(page, MOBILE)
    await expectNoAxeViolations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      MOBILE.width,
    )
  })

  test('ordenar "Menor preço" e ir à página 2 pelo toque', async ({ page }) => {
    await open(page, MOBILE)
    await page.getByRole('combobox', { name: 'Ordenar por' }).click()
    await page.getByRole('option', { name: 'Menor preço' }).click()
    await expect(page).toHaveURL(`${base}${PATH}?ordem=menor-preco`)
    await expect(cardNames(page).first()).toHaveText(BY_LOWEST_PRICE[0]!)

    await page
      .getByRole('navigation', { name: 'Paginação' })
      .getByRole('link', { name: 'Próxima página' })
      .click()
    await expect(page).toHaveURL(`${base}${PATH}?ordem=menor-preco&pagina=2`)
    await expect(cardNames(page)).toHaveText(BY_LOWEST_PRICE.slice(12))
    await expectVisibleFocusRing(results(page))
  })

  // O título "Filtrar" é texto claro sobre a faixa escura (o `SheetTitle` nasce escuro).
  test('axe sem violações com a gaveta aberta', async ({ page }) => {
    await open(page, MOBILE)
    await page.getByRole('button', { name: 'Filtrar' }).click()
    const drawer = page.getByRole('dialog', { name: 'Filtrar' })
    await expect(drawer).toBeVisible()
    // Contraste medido com a gaveta parada, não no meio da entrada (opacidade).
    await drawer.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    )
    await expectNoAxeViolations(page)
  })

  test('toque mínimo de 44 px e sem rolagem lateral', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE, '?linha=ogum')
    expect(await smallTouchTargets(page, 'body')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      MOBILE.width,
    )
  })

  // Cada linha do caminho tem 44 px (a altura da área de toque): a área de "Início" acaba
  // onde a 2ª linha começa.
  test('caminho em duas linhas: a área de toque de "Início" não invade a 2ª linha', async ({
    page,
  }) => {
    await open(page, MOBILE)
    const trail = page.getByRole('navigation', { name: 'Você está aqui' })
    const home = trail.getByRole('link', { name: 'Início' })
    const current = trail.locator('[aria-current="page"]')
    const homeBox = (await home.boundingBox())!
    const currentBox = (await current.boundingBox())!
    // o nome comprido quebra: a categoria começa abaixo de "Início"
    expect(currentBox.y).toBeGreaterThanOrEqual(homeBox.y + homeBox.height)

    // Pontos da 2ª linha que ficam sob a área de toque de "Início" (44 px centrados
    // no texto): o toque ali não pode ir para "Início".
    const hits = await page.evaluate(
      ({ x0, x1, y }) => {
        const out: string[] = []
        for (let x = x0; x <= x1; x += 2) {
          const hit = document.elementFromPoint(x, y)
          if (hit?.closest('a')?.textContent?.trim() === 'Início') out.push(`${x},${y}`)
        }
        return out
      },
      {
        x0: Math.ceil(currentBox.x),
        x1: Math.floor(Math.min(currentBox.x + currentBox.width, homeBox.x + homeBox.width + 8)),
        y: Math.ceil(currentBox.y + 1),
      },
    )
    expect(hits, 'toque na 2ª linha do caminho vai para "Início"').toEqual([])
  })
})

/**
 * Status HTTP de verdade, com e sem o user-agent do Googlebot. Um `loading.tsx` nessas
 * rotas abriria um Suspense e a resposta sairia 200 antes do `permanentRedirect`/`notFound()`
 * (meta refresh e "soft 404" com noindex); por isso `/categoria/[slug]` e `/shop` não têm um.
 */
test.describe('respostas HTTP de verdade', () => {
  for (const [who, userAgent] of [
    ['navegador', undefined],
    ['Googlebot', GOOGLEBOT],
  ] as const) {
    const headers = userAgent ? { 'user-agent': userAgent } : undefined

    test(`${who}: link antigo responde 308 para a categoria`, async ({ request }) => {
      const response = await request.get(`${base}/shop?category=${categoryId}`, {
        maxRedirects: 0,
        headers,
      })
      expect(response.status()).toBe(308)
      expect(response.headers().location).toBe(PATH)
    })

    test(`${who}: categoria desconhecida e página além da última respondem 404`, async ({
      request,
    }) => {
      // Iemanjá sem cristal: combinação sem produto (o vazio é só da página 1)
      const empty = `${PATH}?linha=iemanja&material=e2e-cristal`
      for (const path of ['/categoria/e2e-nao-existe', `${PATH}?pagina=99`, `${empty}&pagina=99`]) {
        const response = await request.get(`${base}${path}`, { maxRedirects: 0, headers })
        expect(response.status(), path).toBe(404)
      }
      const emptyFirstPage = await request.get(`${base}${empty}`, { maxRedirects: 0, headers })
      expect(emptyFirstPage.status()).toBe(200)
      expect(await emptyFirstPage.text()).toContain('Nenhum produto encontrado')
    })
  }
})
