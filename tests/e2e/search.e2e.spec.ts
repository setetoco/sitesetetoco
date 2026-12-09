import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { refreshDevCache } from '../helpers/devCache'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'

/**
 * Busca num navegador de verdade, sobre o catálogo do e2e
 * (tests/helpers/catalogFixtures.ts): a paleta do cabeçalho (atalho Ctrl+K,
 * resultados ao vivo de `/busca/sugestoes`) e a página de resultados
 * (`/shop?q=`). "ogun" acha os produtos de Ogum pela tolerância a erro de
 * digitação do índice (`word_similarity` do pg_trgm, src/lib/search/query.ts):
 * o texto da busca de cada produto tem o nome do Orixá, então todos os
 * publicados de Ogum empatam e a guia aparece entre eles.
 *
 * O `afterAll` de tests/e2e/catalog.e2e.spec.ts (que roda antes, em ordem
 * alfabética) apaga o catálogo do e2e: o `beforeAll` daqui grava de novo e
 * regrava o cache do dev (tests/helpers/devCache.ts); o `afterAll` apaga e
 * regrava sem ele, como lá.
 */
const base = STORE_URL
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 320, height: 800 }

const PUBLISHED = FIXTURE_PRODUCTS.filter((item) => !item.draft)
const OGUM = PUBLISHED.filter((item) => item.orixa === 'ogum')
const GUIDE = PUBLISHED.find((item) => item.title === 'Guia de teste de Ogum')!
/** O produto com variações ("a partir de") e o nome comprido. */
const LONG = PUBLISHED.find((item) => item.variants)!
const LONG_TERM = 'tamanhos'
/**
 * "missanga" não acha nada (semelhança < 0,4) e sugere a palavra do índice mais
 * parecida, "micangas" (do nome do LONG); a tela mostra a grafia do nome. Com
 * "micanga" no índice a própria busca já acharia o produto (≥ 0,4), sem sugestão.
 */
const TYPO = 'missanga'
/** Nenhuma palavra do índice parece com isto (sem "Você quis dizer"). */
const NOTHING = 'xqzwvk'

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  // O dev compila cada rota na 1ª visita (pode passar dos 5 s do `expect`): compila antes
  // as que os testes abrem por navegação do app (Enter da paleta), sem `goto`.
  for (const path of [`/produto/${GUIDE.slug}`, '/shop?q=ogun']) {
    expect((await request.get(`${base}${path}`)).status(), path).toBe(200)
  }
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

async function open(page: Page, viewport: { width: number; height: number }, path = '/') {
  await page.setViewportSize(viewport)
  await page.goto(`${base}${path}`)
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  // Espera a hidratação (antes dela o Ctrl+K e os botões não respondem), não a rede parar
  // (P-2010): a página e o cabeçalho hidratam juntos (não há Suspense entre eles).
  await expectHydrated(heading)
}

const palette = (page: Page) => page.getByRole('dialog', { name: 'Busca de produtos' })
const field = (page: Page) => palette(page).getByRole('combobox', { name: 'Buscar produtos' })
const options = (page: Page) => palette(page).getByRole('listbox').getByRole('option')
/** O "Nada encontrado" visível (a região viva `status` repete a frase, só para o leitor). */
const notFound = (page: Page) =>
  palette(page).locator('p:not([role="status"])', { hasText: `Nada encontrado para '${NOTHING}'.` })
const cardNames = (page: Page) => page.locator('#resultados').getByRole('heading', { level: 3 })

/** Abre a paleta (atalho Ctrl+K no computador, o campo do cabeçalho no celular) e digita. */
async function searchFor(page: Page, term: string, via: 'atalho' | 'toque' = 'atalho') {
  // O Ctrl+K pode chegar antes de o atalho estar ligado: tenta de novo.
  // Só abre se a paleta ainda não está na tela: numa repetição, o gatilho já estaria sob a
  // sobreposição (o clique travaria) e o Ctrl+K cairia no campo, que o ignora.
  await expect(async () => {
    if (!(await palette(page).isVisible())) {
      if (via === 'atalho') await page.keyboard.press('Control+k')
      else await page.getByRole('button', { name: /^Busque por/ }).click()
    }
    await expect(field(page)).toBeFocused({ timeout: 1_000 })
  }).toPass()
  await field(page).fill(term)
}

/** Espera a paleta parar (a entrada anima a opacidade): o contraste é medido parado. */
const settled = (page: Page) =>
  palette(page).evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        // uma animação sem fim (esqueleto, pulso) nunca termina: não espera por ela
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    ),
  )

/** Página inteira (cabeçalho, conteúdo, rodapé e a paleta, se aberta), WCAG 2.2 AA. */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth)

const resultsFor = (total: number, q: string) =>
  total === 0
    ? `Nenhum resultado para '${q}'`
    : `${total} ${total === 1 ? 'resultado' : 'resultados'} para '${q}'`

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
}

test('endereço antigo /products/<slug>?x=1 responde 308 para /produto/<slug>?x=1', async ({
  request,
}) => {
  const response = await request.get(`${base}/products/${GUIDE.slug}?x=1`, { maxRedirects: 0 })
  expect(response.status()).toBe(308)
  expect(response.headers().location).toBe(`/produto/${GUIDE.slug}?x=1`)
})

test.describe('busca em 1440 px', () => {
  test('atalho Ctrl+K, "ogun" mostra a guia; setas + Enter abrem o produto', async ({ page }) => {
    await open(page, DESKTOP)
    await searchFor(page, 'ogun')

    await expect(options(page)).toHaveCount(OGUM.length)
    const guide = options(page).filter({ hasText: GUIDE.title })
    await expect(guide).toHaveCount(1)
    await expect(
      palette(page).getByRole('link', { name: `Ver todos os ${OGUM.length} resultados` }),
    ).toBeVisible()

    // Cada seta muda a opção ativa (o foco fica no campo) e dá a volta nas duas pontas.
    const ids = await options(page).evaluateAll((els) => els.map((el) => el.id))
    const press = async (key: 'ArrowDown' | 'ArrowUp', index: number) => {
      await page.keyboard.press(key)
      await expect(field(page)).toHaveAttribute('aria-activedescendant', ids[index]!)
      await expect(options(page).nth(index)).toHaveAttribute('aria-selected', 'true')
    }
    for (let i = 0; i < ids.length; i++) await press('ArrowDown', i)
    await press('ArrowDown', 0)
    await press('ArrowUp', ids.length - 1)
    await press('ArrowDown', 0)
    const target = ids.indexOf((await guide.getAttribute('id'))!)
    for (let i = 1; i <= target; i++) await press('ArrowDown', i)
    await expect(guide).toHaveAttribute('aria-selected', 'true')
    await expect(field(page)).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
    await expect(palette(page)).toBeHidden()
  })

  test('Enter sem opção ativa vai a /shop?q=ogun com os resultados', async ({ page }) => {
    await open(page, DESKTOP)
    await searchFor(page, 'ogun')
    // espera a resposta da paleta: o Enter não depende dela, mas assim não há corrida
    await expect(options(page)).toHaveCount(OGUM.length)
    await expect(field(page)).not.toHaveAttribute('aria-activedescendant')
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(`${base}/shop?q=ogun`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      resultsFor(OGUM.length, 'ogun'),
    )
    await expect(cardNames(page)).toHaveCount(OGUM.length)
    await expect(cardNames(page).filter({ hasText: GUIDE.title })).toHaveCount(1)
  })

  test('axe com a lista de resultados da paleta aberta', async ({ page }, testInfo) => {
    await open(page, DESKTOP)
    await searchFor(page, 'ogun')
    await expect(options(page)).toHaveCount(OGUM.length)
    await page.keyboard.press('ArrowDown')
    await expect(options(page).first()).toHaveAttribute('aria-selected', 'true')
    await settled(page)
    await expectNoAxeViolations(page)
    await shot(page, testInfo, 'paleta-resultados-1440')
  })

  test('sem resultado: a paleta diz "Nada encontrado" (axe) e a página mostra as categorias', async ({
    page,
  }, testInfo) => {
    await open(page, DESKTOP)
    await searchFor(page, NOTHING)
    await expect(notFound(page)).toBeVisible()
    await expect(palette(page).getByRole('listbox')).toHaveCount(0)
    await expect(field(page)).toHaveAttribute('aria-expanded', 'false')
    await settled(page)
    await expectNoAxeViolations(page)
    await shot(page, testInfo, 'paleta-vazia-1440')

    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`${base}/shop?q=${NOTHING}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(resultsFor(0, NOTHING))
    await expect(
      page.getByRole('heading', { name: `Nada encontrado para '${NOTHING}'` }),
    ).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'Categorias' }).getByRole('link', {
        name: FIXTURE_CATEGORY.title,
      }),
    ).toHaveAttribute('href', `/categoria/${FIXTURE_CATEGORY.slug}`)
    await expect(page.getByRole('link', { name: 'Ver todos os produtos' })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test(`"${TYPO}": "Você quis dizer" com a grafia do cadastro, o link busca a palavra do índice`, async ({
    page,
  }) => {
    await open(page, DESKTOP, `/shop?q=${TYPO}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(resultsFor(0, TYPO))
    const link = page.getByRole('link', { name: "Você quis dizer 'miçangas'?" })
    await expect(link).toHaveAttribute('href', '/shop?q=micangas')
    await link.click()
    await expect(page).toHaveURL(`${base}/shop?q=micangas`)
    await expect(cardNames(page)).toHaveText([LONG.title])
  })

  test('axe na página de resultados', async ({ page }) => {
    await open(page, DESKTOP, '/shop?q=ogun')
    await expect(cardNames(page)).toHaveCount(OGUM.length)
    await expectNoAxeViolations(page)
  })
})

test.describe('busca em 320 px', () => {
  test('nome comprido com "a partir de": a linha cabe, sem rolagem lateral, toque de 44 px', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE)
    await searchFor(page, LONG_TERM, 'toque')
    await expect(options(page)).toHaveCount(1)
    const option = options(page).first()
    await expect(option).toContainText(LONG.title)
    await expect(option).toContainText(/a partir de\s+R\$\s32,90/)
    await expect(palette(page).getByRole('link', { name: 'Ver 1 resultado' })).toBeVisible()
    await settled(page)

    const measured = await option.evaluate((el) => {
      // nome e preço ficam numa coluna (`:scope > span`), um em cima do outro abaixo de `sm`
      const [name, price] = [...el.querySelectorAll<HTMLElement>(':scope > span > span')]
      const box = (node: Element) => node.getBoundingClientRect()
      const lineHeight = parseFloat(getComputedStyle(name!).lineHeight)
      const list = el.closest<HTMLElement>('.overflow-y-auto')!
      return {
        row: { width: box(el).width, height: box(el).height },
        rowOverflow: el.scrollWidth - el.clientWidth,
        listOverflow: list.scrollWidth - list.clientWidth,
        name: {
          width: box(name!).width,
          bottom: box(name!).bottom,
          lines: Math.round(box(name!).height / lineHeight),
          overflow: name!.scrollWidth - name!.clientWidth,
        },
        price: { width: box(price!).width, right: box(price!).right, top: box(price!).top },
        viewport: window.innerWidth,
      }
    })
    testInfo.annotations.push({ type: 'medidas 320 px', description: JSON.stringify(measured) })
    await shot(page, testInfo, 'paleta-nome-comprido-320')

    // nada passa da borda: a linha, a lista e a página
    expect(measured.rowOverflow).toBeLessThanOrEqual(0)
    expect(measured.listOverflow).toBeLessThanOrEqual(0)
    expect(measured.name.overflow).toBeLessThanOrEqual(0)
    expect(measured.price.right).toBeLessThanOrEqual(measured.viewport)
    // em 320 px o nome tem a largura toda (até 3 linhas) e o preço fica embaixo dele
    expect(measured.name.lines).toBeLessThanOrEqual(3)
    expect(measured.price.top).toBeGreaterThanOrEqual(measured.name.bottom)
    expect(await pageWidth(page)).toBeLessThanOrEqual(MOBILE.width)
    expect(await smallTouchTargets(page, '[role="dialog"]')).toEqual([])
  })

  test('axe com a lista de resultados da paleta aberta', async ({ page }) => {
    await open(page, MOBILE)
    await searchFor(page, 'ogun', 'toque')
    await expect(options(page)).toHaveCount(OGUM.length)
    await settled(page)
    await expectNoAxeViolations(page)
  })

  test('axe com "Nada encontrado" na paleta; toque de 44 px', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE)
    await searchFor(page, NOTHING, 'toque')
    await expect(notFound(page)).toBeVisible()
    await settled(page)
    await expectNoAxeViolations(page)
    expect(await pageWidth(page)).toBeLessThanOrEqual(MOBILE.width)
    expect(await smallTouchTargets(page, '[role="dialog"]')).toEqual([])
  })

  for (const [label, q] of [
    ['resultados', 'ogun'],
    ['sem resultado', NOTHING],
  ] as const) {
    test(`/shop?q= (${label}): axe, sem rolagem lateral e toque de 44 px`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await open(page, MOBILE, `/shop?q=${q}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        resultsFor(q === NOTHING ? 0 : OGUM.length, q),
      )
      await expectNoAxeViolations(page)
      expect(await pageWidth(page)).toBeLessThanOrEqual(MOBILE.width)
      expect(await smallTouchTargets(page, 'body')).toEqual([])
      await shot(page, testInfo, `shop-${q}-320`)
    })
  }
})
