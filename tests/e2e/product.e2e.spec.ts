import path from 'path'

import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import {
  deleteCatalogFixtures,
  FIXTURE_CATEGORY,
  FIXTURE_PRODUCTS,
  productFixtureIsStale,
  seedCatalogFixtures,
  showFixturePhotos,
} from '../helpers/catalogFixtures'
import { refreshDevCache, refreshProductPage } from '../helpers/devCache'
import { login } from '../helpers/login'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Página do produto num navegador de verdade, com o catálogo do e2e
 * (tests/helpers/catalogFixtures.ts): o 13 (Pequena R$ 32,90 com estoque,
 * Grande R$ 39,90 esgotada, 4 fotos, aviso, origem e uso), o 14 (esgotado), o
 * 01 (simples, sem nenhum campo novo) e o 15 (rascunho). Como em
 * catalog.e2e.spec.ts: o `beforeAll` grava o que falta (o `afterAll` do
 * catálogo apagou) e regrava o cache do dev; o `afterAll` apaga e regrava.
 * As fotos do 13 ganham um id falso do Cloudinary (`showFixturePhotos`) e o
 * navegador recebe a foto de tests/fixtures no lugar do Cloudinary: sem rede
 * de terceiros e sem foto quebrada.
 */
const base = 'http://localhost:3000'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 320, height: 800 }
const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\//
const PHOTO_FILE = path.resolve(process.cwd(), 'tests/fixtures/foto-1200x900.webp')

const bySlug = (n: number) =>
  FIXTURE_PRODUCTS.find((item) => item.slug === `e2e-catalogo-${String(n).padStart(2, '0')}`)!
const GUIDE = bySlug(13)
const SOLD_OUT = bySlug(14)
const SIMPLE = bySlug(1)
const DRAFT = bySlug(15)
const PHOTOS = GUIDE.photos!.map(({ alt }) => alt)
/** Valor do `?variacao` (slug do `value` da opção, src/lib/product/selection.ts). */
const SMALL = 'e2e-pequena'
const LARGE = 'e2e-grande'
const SAFETY_NOTICE = GUIDE.details!.safetyNotice!
/** Os produtos que este spec abre: a página de cada um tem cache próprio, regravado no início e no fim. */
const PAGES = [GUIDE, SOLD_OUT, SIMPLE]

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon: pode passar de 30 s.
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  // Gravar não atualiza produto já gravado: um 13 de antes dos campos novos ou das fotos sai e volta.
  const { docs } = await payload.find({
    collection: 'products',
    where: { slug: { equals: GUIDE.slug } },
    depth: 0,
    limit: 1,
  })
  if (docs[0] && productFixtureIsStale(docs[0], GUIDE)) await deleteCatalogFixtures(payload)
  if ((await seedCatalogFixtures(payload)) > 0) await refreshDevCache(request)
  await showFixturePhotos(payload)
  // A página do produto tem cache próprio (por slug): regravado com as fotos e os ids de agora.
  for (const { slug } of PAGES) expect(await refreshProductPage(request, slug), slug).toBe(200)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  const payload = await getPayload({ config })
  // o carrinho do "adicionar" aponta para o produto 01: sai antes dele
  await payload.delete({
    collection: 'carts',
    where: { createdAt: { greater_than_equal: startedAt.toISOString() } },
    context: { disableRevalidate: true },
  })
  await cleanupTestUser()
  await deleteCatalogFixtures(payload)
  const html = await refreshDevCache(request)
  expect(html, 'cache do dev regravado sem a categoria do e2e').not.toContain(
    FIXTURE_CATEGORY.title,
  )
  // Sem isto, a página do 13 (apagado, com ids falsos) seguiria no cache para o spec seguinte.
  for (const { slug } of PAGES) expect(await refreshProductPage(request, slug), slug).toBe(404)
})

/** O Cloudinary responde com a foto de tests/fixtures (os ids das fotos do e2e são falsos). */
const serveFixturePhotos = (context: BrowserContext) =>
  context.route(CLOUDINARY, (route) => route.fulfill({ path: PHOTO_FILE }))

test.beforeEach(async ({ context }) => {
  await serveFixturePhotos(context)
})

const purchase = (page: Page) => page.getByRole('region', { name: 'Informações de compra' })
const gallery = (page: Page) => page.getByRole('region', { name: 'Fotos do produto' })
/** O preço principal (Pix e parcelas são `<p>`). */
const price = (page: Page) => purchase(page).locator('span.tnum')
const badge = (page: Page) => purchase(page).locator('[data-slot="badge"]')
const buyButton = (page: Page) =>
  purchase(page).getByRole('button', { name: /^(Adicionar ao carrinho|Esgotado)$/ })
const sizeRadio = (page: Page, label: 'Pequena' | 'Grande') =>
  purchase(page).getByRole('radio', { name: new RegExp(`^${label}\\b`) })
const announcement = (page: Page) => purchase(page).locator('[aria-live="polite"]')
/** A foto principal (a 1ª foto da galeria; as miniaturas vêm depois). */
const mainPhoto = (page: Page) =>
  gallery(page).locator('[data-slot="store-image"]').first().getByRole('img')
const thumbnail = (page: Page, n: number) =>
  gallery(page).getByRole('button', { name: `Foto ${n} de ${PHOTOS.length}` })
const zoomButton = (page: Page) => gallery(page).getByRole('button', { name: 'Ampliar foto' })

/**
 * O React já ligou os eventos neste elemento (hidratação), sem esperar a rede parar.
 * Sem prazo próprio: vale o do teste, como o `networkidle` dos outros specs. Hidratar
 * leva menos de 0,5 s (medido em 42 aberturas); o que passa disso é o servidor de dev
 * compilando ou recarregando a página no meio, e um prazo de 5 s aqui virava teste
 * instável (`toPass` também repete se o elemento sumir num recarregamento).
 */
async function expectHydrated(target: Locator) {
  await expect(async () => {
    expect(
      await target.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps'))),
    ).toBe(true)
  }).toPass()
}

async function open(
  page: Page,
  viewport: { width: number; height: number },
  product = GUIDE,
  query = '',
) {
  await page.setViewportSize(viewport)
  await page.goto(`${base}/produto/${product.slug}${query}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.title)
  await expectHydrated(buyButton(page))
}

/** Tab até `target` (no máximo `max` vezes): prova que o teclado chega lá. */
async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error(`Tab não chegou ao controle em ${max} toques`)
}

/** Página inteira (cabeçalho, conteúdo e rodapé), WCAG 2.2 AA. */
async function expectNoAxeViolations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

/** Escolha mostrada: rádio marcado, rótulo do grupo, preço, selo, botão e foto principal. */
async function expectChoice(page: Page, choice: 'Pequena' | 'Grande') {
  const small = choice === 'Pequena'
  await expect(sizeRadio(page, choice)).toHaveAttribute('aria-checked', 'true')
  await expect(sizeRadio(page, small ? 'Grande' : 'Pequena')).toHaveAttribute(
    'aria-checked',
    'false',
  )
  await expect(purchase(page).getByRole('radiogroup', { name: `Tamanho: ${choice}` })).toBeVisible()
  await expect(price(page)).toHaveText(small ? 'R$ 32,90' : 'R$ 39,90')
  await expect(badge(page)).toHaveText(small ? 'Disponível' : 'Esgotado')
  await expect(buyButton(page)).toHaveText(small ? 'Adicionar ao carrinho' : 'Esgotado')
  // a foto própria do tamanho (3 = Pequena, 4 = Grande)
  await expect(mainPhoto(page)).toHaveAccessibleName(PHOTOS[small ? 2 : 3]!)
}

test.describe('produto em 1440 px', () => {
  test('13 abre na Pequena; "Grande" diz "sem estoque" e o clique não muda nada', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    await expectChoice(page, 'Pequena')
    const large = sizeRadio(page, 'Grande')
    await expect(large).toContainText('sem estoque')
    await expect(large).toHaveAttribute('aria-disabled', 'true')
    // os campos da página do produto, do cadastro
    await expect(purchase(page).getByRole('note', { name: 'Aviso de segurança' })).toContainText(
      SAFETY_NOTICE,
    )
    await expect(purchase(page).getByRole('definition').filter({ hasText: 'Brasil' })).toHaveCount(
      1,
    )
    await expect(page.getByRole('heading', { level: 2, name: 'Uso e cuidados' })).toBeVisible()

    // `aria-disabled` não bloqueia o clique de verdade (o Playwright esperaria "habilitado")
    await large.click({ force: true })
    await expect(announcement(page)).toHaveText('Grande: sem estoque')
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}`)
    await expectChoice(page, 'Pequena')
  })

  test('teclado: Tab chega ao grupo e as setas trocam a escolha (a esgotada só leva o foco)', async ({
    page,
  }) => {
    await open(page, DESKTOP, GUIDE, `?variacao=${LARGE}`)
    // um ponto de Tab por grupo: a opção marcada
    const large = sizeRadio(page, 'Grande')
    await tabTo(page, large)

    await page.keyboard.press('ArrowRight')
    const small = sizeRadio(page, 'Pequena')
    await expect(small).toBeFocused()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
    await expectChoice(page, 'Pequena')
    await expect(announcement(page)).toHaveText('Pequena: R$ 32,90, disponível')

    await page.keyboard.press('ArrowLeft')
    await expect(large).toBeFocused()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
    await expectChoice(page, 'Pequena')
  })

  test('trocar muda o endereço; voltar e avançar do navegador restauram a escolha', async ({
    page,
  }) => {
    await open(page, DESKTOP, GUIDE, `?variacao=${LARGE}`)
    await expectChoice(page, 'Grande')
    const before = await page.evaluate(() => history.length)

    await sizeRadio(page, 'Pequena').click()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
    await expectChoice(page, 'Pequena')
    expect(await page.evaluate(() => history.length)).toBe(before + 1)

    await page.goBack()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${LARGE}`)
    await expectChoice(page, 'Grande')

    await page.goForward()
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
    await expectChoice(page, 'Pequena')
  })

  test('link compartilhado: ?variacao abre na escolha; valor desconhecido abre no padrão', async ({
    page,
  }) => {
    await open(page, DESKTOP, GUIDE, `?variacao=${LARGE}`)
    await expectChoice(page, 'Grande')
    await open(page, DESKTOP, GUIDE, `?variacao=${SMALL}`)
    await expectChoice(page, 'Pequena')
    await open(page, DESKTOP, GUIDE, '?variacao=xyz')
    await expectChoice(page, 'Pequena')
    await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=xyz`)
  })

  test('14 esgotado: selo e botão "Esgotado", bloqueado e focável', async ({ page }) => {
    await open(page, DESKTOP, SOLD_OUT)
    await expect(badge(page)).toHaveText('Esgotado')
    const button = buyButton(page)
    await expect(button).toHaveText('Esgotado')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    // bloqueado por `aria-disabled`, não `disabled`: o teclado chega e o leitor anuncia
    await expect(button).not.toHaveAttribute('disabled')
    await tabTo(page, button)
    await expect(purchase(page).getByRole('radiogroup')).toHaveCount(0)
  })

  test('01 simples: sem seletor nem seções novas; "Adicionar ao carrinho" mostra o aviso', async ({
    page,
  }) => {
    await open(page, DESKTOP, SIMPLE)
    await expect(badge(page)).toHaveText('Disponível')
    await expect(purchase(page).getByRole('radiogroup')).toHaveCount(0)
    await expect(purchase(page).getByRole('note', { name: 'Aviso de segurança' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Uso e cuidados' })).toHaveCount(0)

    await buyButton(page).click()
    await expect(page.getByText('Item adicionado ao carrinho.')).toBeVisible()
  })

  test('miniaturas trocam a principal; zoom abre a foto atual, Esc fecha e o foco volta', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    await expect(thumbnail(page, 3)).toHaveAttribute('aria-current', 'true')

    await thumbnail(page, 1).click()
    await expect(mainPhoto(page)).toHaveAccessibleName(PHOTOS[0]!)
    await expect(thumbnail(page, 1)).toHaveAttribute('aria-current', 'true')
    await expect(thumbnail(page, 3)).not.toHaveAttribute('aria-current')
    await thumbnail(page, 2).click()
    await expect(mainPhoto(page)).toHaveAccessibleName(PHOTOS[1]!)
    // a foto chegou de verdade (a do Cloudinary, servida pelo teste), não o substituto
    await expect
      .poll(() =>
        mainPhoto(page).evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
      )
      .toBe(true)

    const trigger = zoomButton(page)
    await tabTo(page, trigger)
    await page.keyboard.press('Enter')
    const zoom = page.getByRole('dialog', { name: GUIDE.title })
    await expect(zoom).toBeVisible()
    await expect(zoom.getByRole('img', { name: PHOTOS[1]! })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(zoom).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  // Medidas de produto.html que a tela mostra (o jsdom não calcula CSS).
  test('medidas do protótipo: selo, opção, aviso, linha de confiança e entrelinha do texto', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    const css = (target: Locator, props: string[]) =>
      target.evaluate(
        (el, names) => names.map((name) => getComputedStyle(el).getPropertyValue(name)),
        props,
      )
    // .badge: 4 px × 12 px
    expect.soft(await css(badge(page), ['padding-top', 'padding-left'])).toEqual(['4px', '12px'])
    // .var-chip: 18 px dos lados, 8 px entre o check e o texto
    expect
      .soft(await css(sizeRadio(page, 'Pequena'), ['padding-left', 'column-gap']))
      .toEqual(['18px', '8px'])
    // .aviso-cdc: fio de 1 px em volta (4 px à esquerda) e o título em caixa alta
    const notice = purchase(page).getByRole('note', { name: 'Aviso de segurança' })
    expect
      .soft(await css(notice, ['border-top-width', 'border-left-width', 'padding-top']))
      .toEqual(['1px', '4px', '14px'])
    expect.soft(await css(notice.locator('strong'), ['text-transform'])).toEqual(['uppercase'])
    // .c-micro: 10 px abaixo do botão
    const trust = purchase(page).getByText('Compra segura · Mercado Pago')
    const [buttonBox, trustBox] = [await buyButton(page).boundingBox(), await trust.boundingBox()]
    expect.soft(Math.round(trustBox!.y - (buttonBox!.y + buttonBox!.height))).toBe(10)
    // .desc p: entrelinha 1,7 no texto de "Sobre este produto"
    const text = page.getByText(/^Guia de teste em miçangas/)
    const [size, height] = (await css(text, ['font-size', 'line-height'])).map(parseFloat)
    expect.soft(height! / size!).toBeCloseTo(1.7, 2)
  })

  test('axe sem violações (13, com JavaScript)', async ({ page }) => {
    await open(page, DESKTOP)
    await expectNoAxeViolations(page)
  })

  test('axe sem violações com o zoom aberto', async ({ page }) => {
    await open(page, DESKTOP)
    await zoomButton(page).click()
    const zoom = page.getByRole('dialog', { name: GUIDE.title })
    await expect(zoom).toBeVisible()
    // Contraste medido com o zoom parado, não no meio da entrada (opacidade).
    // (`allSettled`: uma animação cancelada no meio rejeita o `finished`, e isso não é falha)
    await zoom.evaluate((el) =>
      Promise.allSettled(
        el.getAnimations({ subtree: true }).map((animation) => animation.finished),
      ),
    )
    await expectNoAxeViolations(page)
  })
})

/** Papéis de controle na árvore de acessibilidade (`ariaSnapshot`: `- radio "Grande" [checked]`). */
const CONTROL_LINE =
  /^- (button|link|radio|checkbox|combobox|textbox|searchbox|option|switch|slider|spinbutton|tab|menuitem)\b/

/**
 * Os controles visíveis da página (papel, nome acessível e estado), em ordem alfabética.
 * O `ariaSnapshot` pula o `<noscript>` (ignorado para ARIA, mesmo renderizado sem
 * JavaScript): os filhos dele entram um a um, por isso a lista é ordenada, não posicional.
 */
async function visibleControls(page: Page): Promise<string[]> {
  const parts = [page.locator('body'), ...(await page.locator('noscript > *').all())]
  const lines: string[] = []
  for (const part of parts) lines.push(...(await part.ariaSnapshot()).split('\n'))
  return lines
    .map((line) => line.trim())
    .filter((line) => CONTROL_LINE.test(line))
    .sort()
}

/**
 * O axe (e o `smallTouchTargets`) rodam como script na página, e sem JavaScript os timers
 * deles nunca disparam (a análise não termina). O CDP aceita `Emulation.setEmulatedMedia`
 * com `scripting: none`, mas não aplica (medido no Chromium 153: `(scripting: none)` segue
 * falso). Então `run` recebe uma cópia: o DOM da página sem JavaScript (o conteúdo do
 * `<noscript>` já virou elementos), sem os `<script>` e com o `<noscript>` como `<div>`,
 * aberta no mesmo endereço (mesmos estilos e fontes) num contexto com JavaScript, onde nada
 * hidrata. Lá o `scripting` é `enabled`: a regra do `noscript:hidden` (Tailwind:
 * `@media (scripting: none)`) entra à mão. A cópia só vale se expõe exatamente os mesmos
 * controles visíveis (papel, nome e estado) que a página sem JavaScript de verdade: isso é
 * conferido antes de `run`.
 */
async function withScriptlessCopy(
  page: Page,
  browser: Browser,
  run: (copy: Page) => Promise<void>,
) {
  const url = page.url()
  const controls = await visibleControls(page)
  expect(controls, 'controles da página sem JavaScript').not.toEqual([])
  const html = (await page.content())
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<(\/?)noscript>/gi, '<$1div>')
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    reducedMotion: 'reduce',
  })
  await serveFixturePhotos(context)
  await context.route(
    (address) => address.href === url,
    (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  )
  const copy = await context.newPage()
  try {
    await copy.goto(url)
    await copy.addStyleTag({ content: '.noscript\\:hidden { display: none !important; }' })
    expect(await visibleControls(copy), 'a cópia expõe os mesmos controles').toEqual(controls)
    await run(copy)
  } finally {
    await context.close()
  }
}

/** Contexto sem JavaScript (com as fotos do e2e servidas) já na página do 13, na Grande. */
async function openWithoutScripts(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport })
  await serveFixturePhotos(context)
  const page = await context.newPage()
  await page.goto(`${base}/produto/${GUIDE.slug}?variacao=${LARGE}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
  return { context, page }
}

test.describe('produto sem JavaScript', () => {
  test('só o formulário nativo; escolher e "Escolher" carrega ?variacao; axe sem violações', async ({
    browser,
  }) => {
    const { context, page } = await openWithoutScripts(browser, DESKTOP)
    try {
      // o grupo ARIA (inerte sem JavaScript) existe e some: fica só o formulário do <noscript>
      const ariaGroup = page.locator('[role="radiogroup"]')
      await expect(ariaGroup).toHaveCount(1)
      await expect(ariaGroup).toBeHidden()
      const form = purchase(page).getByRole('group', { name: 'Tamanho' })
      await expect(form).toBeVisible()
      const large = form.getByRole('radio', { name: /^Grande\b/ })
      const small = form.getByRole('radio', { name: /^Pequena\b/ })
      await expect(purchase(page).getByRole('radio')).toHaveCount(2)
      await expect(large).toBeChecked()
      await expect(large).toBeDisabled()
      await expect(large).toHaveAccessibleName(/sem estoque/)
      await expect(price(page)).toHaveText('R$ 39,90')
      await withScriptlessCopy(page, browser, (copy) => expectNoAxeViolations(copy))

      await form.locator('label').filter({ hasText: 'Pequena' }).click()
      await expect(small).toBeChecked()
      await purchase(page).getByRole('button', { name: 'Escolher' }).click()

      await expect(page).toHaveURL(`${base}/produto/${GUIDE.slug}?variacao=${SMALL}`)
      await expect(price(page)).toHaveText('R$ 32,90')
      await expect(badge(page)).toHaveText('Disponível')
      await expect(form.getByRole('radio', { name: /^Pequena\b/ })).toBeChecked()
    } finally {
      await context.close()
    }
  })

  test('em 320 px: axe sem violações, toque mínimo de 44 px e sem rolagem lateral', async ({
    browser,
  }) => {
    const { context, page } = await openWithoutScripts(browser, MOBILE)
    try {
      await expect(purchase(page).getByRole('button', { name: 'Escolher' })).toBeVisible()
      await withScriptlessCopy(page, browser, async (copy) => {
        await expectNoAxeViolations(copy)
        expect(await smallTouchTargets(copy, 'body')).toEqual([])
        expect(await copy.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          MOBILE.width,
        )
      })
    } finally {
      await context.close()
    }
  })
})

test.describe('produto em 320 px', () => {
  test('axe sem violações', async ({ page }) => {
    await open(page, MOBILE)
    await expectNoAxeViolations(page)
  })

  // 4 miniaturas de 72 px passam de 320 px: a faixa rola por dentro, a página não.
  test('toque mínimo de 44 px e sem rolagem lateral (13, com 4 fotos)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE)
    await expect(thumbnail(page, PHOTOS.length)).toBeAttached()
    expect(await smallTouchTargets(page, 'body')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      MOBILE.width,
    )
  })
})

test.describe('produto que não está à venda', () => {
  test('slug desconhecido e rascunho: 404 da loja', async ({ page, request }) => {
    for (const slug of ['nao-existe', DRAFT.slug]) {
      const response = await request.get(`${base}/produto/${slug}`)
      expect(response.status(), slug).toBe(404)
      await page.goto(`${base}/produto/${slug}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
    }
  })

  /** O endereço da pré-visualização do painel, com o segredo do ambiente de teste. */
  const previewUrl = (target: string) => {
    const secret = process.env.PREVIEW_SECRET
    expect(secret, 'PREVIEW_SECRET do ambiente de teste').toBeTruthy()
    return `${base}/next/preview?${new URLSearchParams({ path: target, previewSecret: secret! })}`
  }

  test('pré-visualização sem login: 403 só com o segredo, e o rascunho segue em 404', async ({
    browser,
  }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      const target = `/produto/${DRAFT.slug}`
      const response = await context.request.get(previewUrl(target))
      expect(response.status()).toBe(403)
      expect(await response.text()).toBe('Você não tem permissão para pré-visualizar esta página.')

      await page.goto(`${base}${target}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
    } finally {
      await context.close()
    }
  })

  test('rascunho na pré-visualização do painel: abre, com noindex', async ({ page }) => {
    await seedTestUser()
    await login({ page, user: testUser })

    const target = `/produto/${DRAFT.slug}`
    await page.goto(previewUrl(target))
    await expect(page).toHaveURL(`${base}${target}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DRAFT.title)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  })

  test('sair do painel (sem o payload-token) com o cookie do rascunho: o rascunho volta a ser 404', async ({
    page,
  }) => {
    await seedTestUser()
    await login({ page, user: testUser })
    const target = `/produto/${DRAFT.slug}`
    await page.goto(previewUrl(target))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DRAFT.title)

    // Só o login sai; o cookie do modo rascunho do Next (o mesmo para todo mundo) fica.
    await page.context().clearCookies({ name: 'payload-token' })
    const names = (await page.context().cookies(base)).map((cookie) => cookie.name)
    expect(names).toContain('__prerender_bypass')
    expect(names).not.toContain('payload-token')

    await page.goto(`${base}${target}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
  })
})

test.describe('produto com o preço mudado no painel', () => {
  /** O preço do 01 nas fixtures e o novo que o teste grava (e devolve no fim). */
  const OLD = { cents: SIMPLE.cents, text: 'R$ 19,90' }
  const NEW = { cents: 2490, text: 'R$ 24,90' }

  /**
   * Salvar o produto publicado expira a tag `catalog` na hora (`{ expire: 0 }`,
   * src/collections/Products/revalidateShowcase.ts): a 1ª visita depois já busca o preço
   * novo. Pela API REST como admin, que passa pelos hooks dentro do Next (a API local do
   * spec grava com `disableRevalidate` e fora do Next: não limparia o cache do servidor).
   *
   * O documento da página vem por `route.fetch`. O `context.route` do `beforeEach` (fotos do
   * Cloudinary) liga a interceptação, o Playwright desliga o cache do Chromium e ele manda
   * `Cache-Control: no-cache` em toda navegação; o dev do Next pula o cache de dados com esse
   * cabeçalho (next/dist/server/lib/incremental-cache) e a página viria nova até com `'max'`.
   * O `route.fetch` não repassa o cabeçalho: a visita lê o cache como a de um cliente comum.
   */
  test('a 1ª visita depois de mudar o preço já mostra o preço novo', async ({ page, request }) => {
    expect(OLD.cents, 'preço do 01 nas fixtures').toBe(1990)
    await seedTestUser()
    const signIn = await request.post(`${base}/api/users/login`, { data: testUser })
    expect(signIn.status()).toBe(200)
    const { token } = (await signIn.json()) as { token: string }
    const payload = await getPayload({ config })
    const { docs } = await payload.find({
      collection: 'products',
      where: { slug: { equals: SIMPLE.slug } },
      depth: 0,
      limit: 1,
    })
    const id = docs[0]!.id
    const setPrice = async (cents: number) => {
      const response = await request.patch(`${base}/api/products/${id}`, {
        headers: { Authorization: `JWT ${token}` },
        data: { priceInBRL: cents },
      })
      expect(response.status(), `preço ${cents}`).toBe(200)
    }

    const url = `${base}/produto/${SIMPLE.slug}`
    await page.route(url, async (route) => route.fulfill({ response: await route.fetch() }))
    /** Uma visita: o preço que o servidor mandou no HTML (sem esperar a hidratação). */
    const visit = async () => {
      await page.goto(url)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(SIMPLE.title)
      return price(page)
    }
    // 1ª visita: a página do 01 fica no cache com o preço de agora
    await expect(await visit()).toHaveText(OLD.text)
    try {
      await setPrice(NEW.cents)
      // uma visita só: com `'max'` ela ainda receberia a página guardada, com o preço velho
      await expect(await visit()).toHaveText(NEW.text)
    } finally {
      await setPrice(OLD.cents)
    }
  })
})
