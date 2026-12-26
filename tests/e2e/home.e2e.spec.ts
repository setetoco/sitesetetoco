import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { waitForFiniteAnimations } from '../helpers/checkoutE2e'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'
import { expectHydrated } from '../helpers/hydration'

/**
 * Home, cabeçalho e rodapé num navegador de verdade, com a home do protótipo
 * gravada no banco de teste pelo `webServer` (tests/helpers/seedHomeCli.ts).
 */
const url = `${STORE_URL}/`
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 320, height: 800 }

/** Mais que um giro do carrossel (6 s) e da barra de avisos (5 s). */
const LONGER_THAN_A_TURN_MS = 7000

async function open(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport)
  await page.goto(url)
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  // Espera a hidratação (antes dela os botões não respondem), não a rede parar (P-2010): a
  // página e o cabeçalho hidratam juntos (não há Suspense entre eles).
  await expectHydrated(heading)
}

/** Página inteira (cabeçalho, conteúdo e rodapé), WCAG 2.2 AA. */
async function expectNoAxeViolations(page: Page) {
  // O submenu e a gaveta já contam como visíveis no começo da entrada, ainda quase transparentes.
  await waitForFiniteAnimations(page)
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
  ).toEqual([])
}

const activeSlide = (page: Page) =>
  page
    .getByRole('region', { name: 'Orixás' })
    .locator('[aria-roledescription="slide"]:not([aria-hidden="true"])')

const announcement = (page: Page) => page.locator('[data-slot="announcement"]')

/** Tira o foco e o mouse do carrossel e da barra: os dois só pausam enquanto duram. */
async function leaveAlone(page: Page) {
  await page.mouse.move(DESKTOP.width - 1, DESKTOP.height - 1)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

test.describe('home: axe na página inteira', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`sem violações (WCAG 2.2 AA) em ${viewport.width} px`, async ({ page }, testInfo) => {
      await open(page, viewport)
      await expectNoAxeViolations(page)
      await page.screenshot({
        path: testInfo.outputPath(`home-${viewport.width}.png`),
        fullPage: true,
      })
    })
  }

  test('com um submenu aberto (1440 px)', async ({ page }) => {
    await open(page, DESKTOP)
    const nav = page.getByRole('navigation', { name: 'Categorias' })
    await nav.getByRole('button').first().click()
    await expect(nav.getByRole('group', { name: /^Subcategorias de / })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test('com a gaveta aberta (320 px)', async ({ page }) => {
    await open(page, MOBILE)
    await page.getByRole('button', { name: 'Abrir menu' }).click()
    await expect(page.getByRole('dialog', { name: 'Menu de navegação' })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test('com a paleta de busca aberta (320 px)', async ({ page }) => {
    await open(page, MOBILE)
    await page.getByRole('button', { name: /^Busque por/ }).click()
    await expect(page.getByRole('dialog', { name: 'Busca de produtos' })).toBeVisible()
    await expectNoAxeViolations(page)
  })

  test('com o mini-carrinho aberto (1440 px)', async ({ page }) => {
    await open(page, DESKTOP)
    await page.getByRole('button', { name: /^Carrinho, / }).click()
    await expect(page.getByRole('dialog', { name: 'Seu carrinho' })).toBeVisible()
    await expectNoAxeViolations(page)
  })
})

test.describe('home em 320 px', () => {
  test('toque mínimo de 44 px em todo elemento clicável, cabeçalho e rodapé inclusos', async ({
    page,
  }) => {
    // Movimento reduzido: carrossel (6 s) e barra de avisos (5 s) nascem parados, então
    // nenhum controle é medido no meio de uma transição. Os elementos são os mesmos.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE)
    expect(await smallTouchTargets(page, 'body')).toEqual([])
  })

  test('selo EXEMPLO da barra de avisos não cobre o texto; botões da barra com 44 px', async ({
    page,
  }) => {
    await open(page, MOBILE)
    const bar = page.getByRole('region', { name: 'Avisos da loja' })
    const text = await announcement(page).boundingBox()
    const seal = await bar.locator('[data-slot="example-seal"]').boundingBox()
    expect(text && seal).toBeTruthy()
    const overlaps =
      text!.x < seal!.x + seal!.width &&
      seal!.x < text!.x + text!.width &&
      text!.y < seal!.y + seal!.height &&
      seal!.y < text!.y + text!.height
    expect(overlaps, 'selo por cima do texto do aviso').toBe(false)
    expect(await smallTouchTargets(page, '[aria-label="Avisos da loja"]')).toEqual([])
  })
})

/**
 * Textos de 120 caracteres no aviso, no nome do Orixá do slide ativo e no nome
 * do 1º produto da vitrine (na home de exemplo, o cartão de exemplo). Gravados
 * pelo Local API com `disableRevalidate` (este processo não é o Next). Para o
 * servidor de dev ler o banco, e não o `unstable_cache` dos globais, as
 * requisições levam `cache-control: no-cache`: no dev o Next ignora o cache de
 * dados nesse caso (next/dist/server/lib/incremental-cache) e grava o resultado
 * novo nele. Por isso, depois de restaurar, uma última requisição `no-cache`
 * regrava o cache com o conteúdo original (os outros testes não veem os textos longos).
 */
test.describe('home em 320 px com textos de 120 caracteres', () => {
  const LONG_ANNOUNCEMENT =
    'Enviamos pelos Correios para todo o Brasil: velas, guias, firmas, pedras e ervas para Umbanda e Candomblé, com muito axé'
  const LONG_ORIXA =
    'Iemanjá, Rainha do Mar, Mãe de todas as cabeças, Senhora das águas salgadas, protetora dos pescadores e de cada família.'
  const LONG_PRODUCT =
    'Kit de firmas, velas de sete dias e guias de miçangas com banho de ervas para proteção e abertura de caminhos no seu lar'
  const context = { disableRevalidate: true }

  test('sem rolagem lateral e nenhum dos textos sai da caixa', async ({ page, request }) => {
    // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
    test.setTimeout(90_000)
    for (const text of [LONG_ANNOUNCEMENT, LONG_ORIXA, LONG_PRODUCT]) expect(text).toHaveLength(120)

    const payload = await getPayload({ config })
    const header = await payload.findGlobal({ slug: 'header', depth: 0 })
    const {
      docs: [home],
    } = await payload.find({
      collection: 'pages',
      where: { slug: { equals: 'home' } },
      depth: 0,
      limit: 1,
    })
    expect(home, 'home do protótipo gravada pelo webServer').toBeTruthy()
    const layout = home!.layout ?? []
    const hero = layout.find((block) => block.blockType === 'heroOrixas')
    const showcase = layout.find((block) => block.blockType === 'productShowcase')
    const firstOrixa = hero?.slides?.[0]?.orixa
    expect(typeof firstOrixa).toBe('number')
    expect(showcase?.exampleCards?.length).toBeGreaterThan(0)
    const orixa = await payload.findByID({ collection: 'orixas', id: firstOrixa as number })
    const announcements = header.announcements ?? []
    expect(announcements.length).toBeGreaterThan(0)

    const longLayout = layout.map((block) =>
      block.blockType === 'productShowcase'
        ? {
            ...block,
            exampleCards: (block.exampleCards ?? []).map((card, index) =>
              index === 0 ? { ...card, name: LONG_PRODUCT } : card,
            ),
          }
        : block,
    )

    try {
      await payload.updateGlobal({
        slug: 'header',
        data: {
          announcements: announcements.map((item, index) =>
            index === 0 ? { ...item, text: LONG_ANNOUNCEMENT, highlight: null } : item,
          ),
        },
        context,
      })
      await payload.update({
        collection: 'orixas',
        id: orixa.id,
        data: { title: LONG_ORIXA },
        context,
      })
      await payload.update({
        collection: 'pages',
        id: home!.id,
        data: { layout: longLayout },
        context,
      })

      await page.setExtraHTTPHeaders({ 'cache-control': 'no-cache' })
      // Movimento reduzido: o aviso e o slide longos ficam na tela enquanto mede.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await open(page, MOBILE)
      await expect(announcement(page)).toHaveText(LONG_ANNOUNCEMENT)
      await expect(activeSlide(page)).toContainText(LONG_ORIXA)
      const card = page.getByText(LONG_PRODUCT, { exact: true })
      await expect(card).toBeVisible()

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        MOBILE.width,
      )
      // Quebra de linha (ou corte com reticências) dentro da caixa, nunca texto vazando.
      for (const box of [announcement(page), activeSlide(page).getByText(LONG_ORIXA), card]) {
        const fits = await box.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return el.scrollWidth <= el.clientWidth && r.left >= 0 && r.right <= window.innerWidth
        })
        expect(fits, await box.evaluate((el) => el.textContent ?? '')).toBe(true)
      }
    } finally {
      await payload.updateGlobal({ slug: 'header', data: { announcements }, context })
      await payload.update({
        collection: 'orixas',
        id: orixa.id,
        data: { title: orixa.title },
        context,
      })
      await payload.update({ collection: 'pages', id: home!.id, data: { layout }, context })
      const refreshed = await request.get(url, { headers: { 'cache-control': 'no-cache' } })
      const html = await refreshed.text()
      for (const text of [LONG_ANNOUNCEMENT, LONG_ORIXA, LONG_PRODUCT]) {
        expect(html, 'cache do dev regravado com o conteúdo original').not.toContain(text)
      }
    }
  })

  test('aviso longo: corte em 2 linhas, centralizado, com as reticências dentro da caixa', async ({
    page,
  }) => {
    // O antigo, o novo e mais 3 de 100 a 120 caracteres; cada um também girado palavra
    // a palavra, para o corte cair em pontos diferentes (vale para qualquer texto).
    const texts = [
      'Frete grátis para todo o Brasil nas compras acima de R$ 199 com entrega veloz e embalagem discreta, nesta semana na loja',
      LONG_ANNOUNCEMENT,
      'Velas de sete dias, guias de miçangas e ervas frescas para banho e defumação, separadas com cuidado para você',
      'Atendimento de segunda a sábado: dúvidas sobre firmezas, oferendas e kits respondidas com calma e respeito',
      'Pagamento por Pix ou cartão pelo Mercado Pago; acompanhe seu pedido pelo código de rastreio dos Correios',
    ]
    for (const text of texts) expect(text.length).toBeGreaterThanOrEqual(100)
    const variants = texts.flatMap((text) => {
      const words = text.split(' ')
      return words.map((_, at) => [...words.slice(at), ...words.slice(0, at)].join(' '))
    })

    // Movimento reduzido: o aviso não gira enquanto o texto é trocado.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, MOBILE)
    // No desenvolvimento os avisos do seed são de exemplo: o selo EXEMPLO fica na mesma linha,
    // depois do texto, e tira largura dele. O corte tem de valer com o selo na tela.
    const seal = page
      .getByRole('region', { name: 'Avisos da loja' })
      .locator('[data-slot="example-seal"]')
    await expect(seal).toBeVisible()
    await expect(seal).toHaveText('EXEMPLO')
    // Troca só o texto dentro do mesmo elemento, sem mexer na estrutura (nada vai ao banco).
    const problems = await announcement(page).evaluate((el, all) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const nodes: Text[] = []
      while (walker.nextNode()) nodes.push(walker.currentNode as Text)
      const [first, ...rest] = nodes
      if (!first) return ['aviso sem texto']
      const sealEl = el.parentElement?.querySelector<HTMLElement>('[data-slot="example-seal"]')
      if (!sealEl) return ['selo EXEMPLO fora da linha do aviso']
      const row = el.parentElement!.getBoundingClientRect()
      const original = nodes.map((node) => node.data)
      for (const node of rest) node.data = ''
      const found: string[] = []
      const align = getComputedStyle(first.parentElement!).textAlign
      if (align !== 'center') found.push(`text-align ${align}`)
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
      for (const text of all) {
        first.data = text
        const over = el.scrollWidth - el.clientWidth
        const lines = el.getBoundingClientRect().height / lineHeight
        if (over > 0) found.push(`sobra ${over} px: ${text}`)
        if (lines > 2.01) found.push(`${lines.toFixed(1)} linhas: ${text}`)
        // O selo inteiro, numa linha, depois do texto (sem cobrir as reticências) e dentro da linha.
        const box = el.getBoundingClientRect()
        const badge = sealEl.getBoundingClientRect()
        if (sealEl.scrollWidth > sealEl.clientWidth || badge.height > lineHeight * 1.5) {
          found.push(`selo espremido: ${text}`)
        }
        if (badge.left < box.right) {
          found.push(`selo sobre o texto (${Math.round(box.right - badge.left)} px): ${text}`)
        }
        if (badge.right > row.right) found.push(`selo fora da linha: ${text}`)
      }
      nodes.forEach((node, at) => (node.data = original[at]!))
      return found
    }, variants)
    expect(problems).toEqual([])
  })
})

test.describe('home: estrutura e movimento', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`um único h1 e nenhum salto de nível nos títulos (${viewport.width} px)`, async ({
      page,
    }) => {
      await open(page, viewport)
      // Pelo papel: só os títulos que o leitor de tela encontra (ocultos ficam de fora).
      const levels = await page
        .getByRole('heading')
        .evaluateAll((headings) =>
          headings.map((h) => Number(h.getAttribute('aria-level') ?? h.tagName.slice(1))),
        )
      expect(levels.filter((level) => level === 1)).toHaveLength(1)
      // "Categorias populares" (h2) vem antes do hero, como no protótipo: ordem de leitura,
      // não salto. Salto é descer mais de um nível de uma vez (h2 → h4).
      levels.forEach((level, index) => {
        const previous = index === 0 ? 1 : levels[index - 1]!
        expect(level, `título ${index + 1} (h${level} depois de h${previous})`).toBeLessThanOrEqual(
          previous + 1,
        )
      })
    })
  }

  test('selo EXEMPLO aparece no desenvolvimento', async ({ page }) => {
    await open(page, DESKTOP)
    await expect(page.locator('[data-slot="example-seal"]').first()).toBeVisible()
    await expect(page.getByText('EXEMPLO', { exact: true }).first()).toBeVisible()
  })

  test('"Pausar": o slide ativo não muda em 7 s', async ({ page }) => {
    // Relógio simulado (corre normal até o `runFor`): os 7 s passam na hora, sem espera fixa.
    await page.clock.install()
    await open(page, DESKTOP)
    const first = await activeSlide(page).getAttribute('aria-label')
    // Antes, prova que gira sozinho (senão a pausa passaria sem pausar nada).
    await expect(activeSlide(page)).not.toHaveAttribute('aria-label', first!, {
      timeout: LONGER_THAN_A_TURN_MS,
    })
    await page
      .getByRole('region', { name: 'Orixás' })
      .getByRole('button', { name: 'Pausar' })
      .click()
    await leaveAlone(page)
    const paused = await activeSlide(page).getAttribute('aria-label')
    await page.clock.runFor(LONGER_THAN_A_TURN_MS)
    await expect(activeSlide(page)).toHaveAttribute('aria-label', paused!)
    await expect(
      page.getByRole('region', { name: 'Orixás' }).getByRole('button', { name: 'Reproduzir' }),
    ).toBeVisible()
  })

  test('movimento reduzido: carrossel e barra de avisos parados', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    // Relógio simulado (corre normal até o `runFor`): os 7 s passam na hora, sem espera fixa.
    await page.clock.install()
    await open(page, DESKTOP)
    await leaveAlone(page)
    const slide = await activeSlide(page).getAttribute('aria-label')
    const text = await announcement(page).textContent()
    await page.clock.runFor(LONGER_THAN_A_TURN_MS)
    await expect(activeSlide(page)).toHaveAttribute('aria-label', slide!)
    await expect(announcement(page)).toHaveText(text!)
    // Parados até a pessoa pedir: os dois oferecem "Reproduzir".
    await expect(
      page.getByRole('region', { name: 'Orixás' }).getByRole('button', { name: 'Reproduzir' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reproduzir avisos' })).toBeVisible()
  })
})

test.describe('home pelo teclado', () => {
  test('o 1º Tab é "Ir para o conteúdo" e leva ao <main>', async ({ page }) => {
    await open(page, DESKTOP)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('main#conteudo')).toBeFocused()
  })

  test('submenu: Tab chega, Enter abre, Esc fecha e o foco volta ao botão (1440 px)', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    const nav = page.getByRole('navigation', { name: 'Categorias' })
    const button = nav.getByRole('button').first()
    await tabUntil(page, button)
    await page.keyboard.press('Enter')
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    const panel = nav.getByRole('group', { name: /^Subcategorias de / })
    await expect(panel).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(panel.getByRole('link').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(button).toBeFocused()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  test('gaveta: Tab chega, Enter abre com o foco dentro, Esc fecha e o foco volta (320 px)', async ({
    page,
  }) => {
    await open(page, MOBILE)
    const trigger = page.getByRole('button', { name: 'Abrir menu' })
    await tabUntil(page, trigger)
    await page.keyboard.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Menu de navegação' })
    await expect(drawer).toBeVisible()
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('paleta: Tab chega, Enter abre no campo, Esc fecha e o foco volta (1440 px)', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    const trigger = page.getByRole('banner').getByRole('button', { name: /^Busque por/ })
    await tabUntil(page, trigger)
    await page.keyboard.press('Enter')
    const palette = page.getByRole('dialog', { name: 'Busca de produtos' })
    await expect(palette).toBeVisible()
    await expect(palette.getByRole('combobox', { name: 'Buscar produtos' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('fechar a barra de avisos pelo teclado não deixa o foco no <body> (1440 px)', async ({
    page,
  }) => {
    await open(page, DESKTOP)
    const close = page.getByRole('button', { name: 'Fechar aviso' })
    await tabUntil(page, close)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('region', { name: 'Avisos da loja' })).toHaveCount(0)
    const focused = await page.evaluate(() => document.activeElement?.tagName)
    expect(focused).not.toBe('BODY')
    expect(focused).toBeTruthy()
  })

  for (const viewport of [DESKTOP, MOBILE]) {
    test(`o elemento focado nunca fica sob o cabeçalho preso (${viewport.width} px)`, async ({
      page,
    }) => {
      await open(page, viewport)
      // Ida até o rodapé e volta até o topo: na volta o elemento entra pela borda de cima,
      // onde o cabeçalho preso fica (o `scroll-padding` de tokens.css é que o protege).
      let reachedFooter = false
      for (let i = 0; i < 600; i++) {
        await page.keyboard.press('Tab')
        const focus = await focusedUnderHeader(page)
        if (!focus) break // saiu da página depois do último elemento
        expect.soft(focus.covered, `ida: ${focus.id}`).toBe(false)
        reachedFooter ||= focus.inFooter
      }
      expect(reachedFooter, 'o Tab percorreu a página até o rodapé').toBe(true)

      let reachedTop = false
      for (let i = 0; i < 600 && !reachedTop; i++) {
        await page.keyboard.press('Shift+Tab')
        const focus = await focusedUnderHeader(page)
        if (!focus) break
        expect.soft(focus.covered, `volta: ${focus.id}`).toBe(false)
        reachedTop = focus.isFirst
      }
      expect(reachedTop, 'o Shift+Tab voltou até "Ir para o conteúdo"').toBe(true)
    })
  }
})

/**
 * O elemento focado está por baixo do cabeçalho preso? (divide área com ele e,
 * no meio dessa área, o que aparece é o cabeçalho). `null` = foco fora da página.
 */
function focusedUnderHeader(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el || el === document.body) return null
    const header = document.querySelector('header')!
    const id = `${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40)}`
    const inFooter = !!el.closest('footer')
    const isFirst = el.textContent?.trim() === 'Ir para o conteúdo'
    if (header.contains(el)) return { id, covered: false, inFooter, isFirst }
    const a = el.getBoundingClientRect()
    const b = header.getBoundingClientRect()
    const top = Math.max(a.top, b.top)
    const bottom = Math.min(a.bottom, b.bottom)
    const left = Math.max(a.left, b.left)
    const right = Math.min(a.right, b.right)
    const hit =
      bottom > top && right > left
        ? document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
        : null
    return { id, covered: !!hit && header.contains(hit), inFooter, isFirst }
  })
}

/** Tab até o foco chegar em `target` (falha se não chegar em 200 toques). */
async function tabUntil(page: Page, target: ReturnType<Page['locator']>) {
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement)) return
  }
  throw new Error('o Tab não chegou ao elemento')
}
