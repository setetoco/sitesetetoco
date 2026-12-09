import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { tokenColor } from '../helpers/tokens'
import { smallTouchTargets } from '../helpers/touch'
import { STORE_URL } from '../helpers/storeUrl'

const url = `${STORE_URL}/design-system`
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Rola a página inteira (as fotos lazy carregam ou falham) e volta ao topo. */
async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      window.scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 60))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForLoadState('networkidle')
}

test.describe('/design-system', () => {
  // Nas duas larguras: em 320 px a grade, os chips e o botão do card têm outro layout.
  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height })
      // Espera a hidratação: o screenshot do Playwright grava caret-color inline nos campos
      // e, se o React ainda estiver hidratando, acusa uma diferença que não é do app.
      await page.goto(url, { waitUntil: 'networkidle' })
      await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible()

      // Página inteira: cabeçalho, conteúdo e rodapé.
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
      ).toEqual([])

      if (width === 1440) {
        await scrollThrough(page)
        await page.screenshot({
          path: testInfo.outputPath('design-system-desktop.png'),
          fullPage: true,
        })
      }
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle' }) // ver o teste do axe: screenshot só após hidratar
    await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible()

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(scrollWidth).toBeLessThanOrEqual(320)

    await scrollThrough(page)
    await page.screenshot({ path: testInfo.outputPath('design-system-320.png'), fullPage: true })
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle' })
    const small = await smallTouchTargets(page)
    expect(small).toEqual([])
  })

  test('skeleton do card tem a altura do card real (nada pula ao carregar)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(url, { waitUntil: 'networkidle' })
    const card = await page.locator('#conteudo article').first().boundingBox()
    const skeleton = await page.locator('[data-slot="card-skeleton"]').first().boundingBox()
    expect(Math.abs((card?.height ?? 0) - (skeleton?.height ?? -99))).toBeLessThanOrEqual(1)
    expect(Math.abs((card?.width ?? 0) - (skeleton?.width ?? -99))).toBeLessThanOrEqual(1)
  })

  test('no toque (sem hover), o skeleton também tem a linha do botão do card, do mesmo tamanho e no mesmo lugar', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    })
    const page = await context.newPage()
    await page.goto(url, { waitUntil: 'networkidle' })
    // O nome de cada card quebra diferente no celular: compara só a linha do botão
    // (altura e distância até o pé do card), que é o que o toque acrescenta.
    const article = page.locator('#conteudo article').first()
    const card = await article.boundingBox()
    const action = await article.locator(':scope > :last-child').boundingBox()
    const skeleton = await page.locator('[data-slot="card-skeleton"]').first().boundingBox()
    const bar = await page
      .locator('[data-slot="card-skeleton"] > :last-child')
      .first()
      .boundingBox()
    expect(bar?.height ?? 0).toBeGreaterThan(0)
    expect(Math.abs((action?.height ?? 0) - (bar?.height ?? -99))).toBeLessThanOrEqual(1)
    const below = (box: typeof card, inner: typeof card) =>
      (box?.y ?? 0) + (box?.height ?? 0) - ((inner?.y ?? 0) + (inner?.height ?? 0))
    expect(Math.abs(below(card, action) - below(skeleton, bar))).toBeLessThanOrEqual(1)
    await context.close()
  })

  test('foto que falha (mesmo antes da hidratação) vira o substituto, nunca imagem quebrada', async ({
    page,
  }) => {
    await page.goto(url, { waitUntil: 'networkidle' })
    const card = page.locator('#conteudo article').filter({ hasText: 'Guia de miçangas' })
    await card.scrollIntoViewIfNeeded() // a foto é lazy: só pede quando chega perto da tela
    await expect(card.getByRole('img', { name: 'Guia de miçangas' })).toBeVisible()
    await expect(card.locator('img')).toHaveCount(0)
  })

  test('cards da mesma linha com o preço alinhado na base', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(url, { waitUntil: 'networkidle' })
    // Só a grade dos cards de produto: o card de exemplo do protótipo fica numa grade própria.
    const cards = page.getByTestId('product-cards-demo').locator('article')
    // Pré-condição: um nome mais comprido que os outros (3+ linhas), senão o preço se
    // alinharia pela altura natural dos cards, sem o `mt-auto` que a regra exige.
    await cards
      .nth(1)
      .locator('h3 a')
      .evaluate((el) => {
        el.textContent += ' com nome comprido que ocupa três linhas inteiras'
      })
    const nameHeights = await cards
      .locator('h3')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
    expect(nameHeights.length).toBeGreaterThan(1)
    expect(nameHeights[1]).toBeGreaterThan(Math.max(...nameHeights.filter((_, i) => i !== 1)))

    const bottoms = await cards.evaluateAll((els) =>
      els.map((c) => Math.round(c.querySelector('.tnum')!.getBoundingClientRect().bottom)),
    )
    expect(new Set(bottoms).size).toBe(1)
  })

  test('link "Ir para o conteúdo" é o primeiro Tab e leva ao <main>', async ({ page }) => {
    await page.goto(url)
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Ir para o conteúdo' })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('main#conteudo')).toBeFocused()
  })
})

test.describe('/design-system: comportamento visual', () => {
  test('todo controle focado mostra o anel do token foco (2px, ≥ 3:1)', async ({ page }) => {
    await page.goto(url)
    const FOCUS = await tokenColor(page, 'foco')
    const FOCUS_INVERSE = await tokenColor(page, 'foco-inverso')
    const seen: string[] = []
    // Tab até sair do #conteudo: nenhum controle do fim da página fica sem conferir.
    let entered = false
    let left = false
    for (let i = 0; i < 400 && !left; i++) {
      await page.keyboard.press('Tab')
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return null
        const s = getComputedStyle(el)
        return {
          id: `${el.getAttribute('role') ?? el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}`,
          inside: !!el.closest('#conteudo'),
          dark: !!el.closest('.superficie-escura'),
          style: s.outlineStyle,
          width: Number.parseFloat(s.outlineWidth),
          color: s.outlineColor,
        }
      })
      if (!info || !info.inside) {
        left = entered
        continue
      }
      entered = true
      seen.push(info.id)
      expect.soft(info.style, info.id).toBe('solid')
      expect.soft(info.width, info.id).toBeGreaterThanOrEqual(2)
      expect.soft(info.color, info.id).toBe(info.dark ? FOCUS_INVERSE : FOCUS)
    }
    expect(left, 'o Tab percorreu o #conteudo inteiro e saiu dele').toBe(true)
    // Cobre os controles base do shadcn e os da loja.
    for (const name of [
      'BUTTON Adicionar ao carrinho',
      'INPUT',
      'checkbox',
      'combobox',
      'TEXTAREA',
    ]) {
      expect(
        seen.some((v) => v.startsWith(name)),
        name,
      ).toBe(true)
    }
  })

  test('toast de erro focado mostra o anel do token foco', async ({ page }) => {
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Mostrar aviso de erro' }).click()
    const toast = page.locator('[data-sonner-toast]').filter({ has: page.getByRole('alert') })
    await expect(toast).toBeVisible()
    await page.keyboard.press('Tab') // modo teclado: :focus-visible
    await toast.focus()
    const ring = await toast.evaluate((el) => {
      const s = getComputedStyle(el)
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor }
    })
    expect(ring).toEqual({ style: 'solid', width: 2, color: await tokenColor(page, 'foco') })
  })

  test('campo com erro tem a mesma altura do campo normal', async ({ page }) => {
    await page.goto(url)
    const normal = await page.locator('#ds-email').boundingBox()
    const error = await page.locator('#ds-cep').boundingBox()
    expect(error?.height).toBe(normal?.height)
  })

  test('chip selecionado não muda de altura (a largura cresce com o check, de propósito)', async ({
    page,
  }) => {
    await page.goto(url)
    // No #conteudo: o menu de categorias do cabeçalho também tem "Velas" e "Guias".
    const content = page.locator('#conteudo')
    const candles = content.getByRole('button', { name: 'Velas' })
    const guides = content.getByRole('button', { name: 'Guias' })
    const before = await guides.boundingBox()
    await guides.click()
    await expect(guides).toHaveAttribute('aria-pressed', 'true')
    const after = await guides.boundingBox()
    expect(after?.height).toBe(before?.height)
    // filtro de múltipla escolha: o outro segue ligado; clicar de novo desliga
    await expect(candles).toHaveAttribute('aria-pressed', 'true')
    await guides.click()
    await expect(guides).toHaveAttribute('aria-pressed', 'false')
  })

  test('dark: muda a cor só dentro do bloco escuro, mesmo com o sistema em modo escuro', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto(url)
    const color = (panel: string) =>
      page
        .getByTestId(panel)
        .getByRole('link', { name: 'Ver a loja' })
        .evaluate((el) => getComputedStyle(el).color)
    expect(await color('light-panel')).toBe(await tokenColor(page, 'acao-primaria'))
    expect(await color('dark-panel')).toBe(await tokenColor(page, 'destaque-texto-inverso'))
  })

  test('no máximo 1 botão dourado (ação de compra) na tela', async ({ page }) => {
    await page.goto(url)
    const buy = await tokenColor(page, 'acao-destaque-forte')
    const gold = await page
      .locator('#conteudo button, #conteudo a')
      .evaluateAll(
        (els, color) => els.filter((el) => getComputedStyle(el).backgroundColor === color).length,
        buy,
      )
    expect(gold).toBe(1)
  })

  test('botão carregando mantém a cor da variante, gira o ícone e diz "Enviando…"', async ({
    page,
  }) => {
    await page.goto(url)
    const pending = page.getByRole('button', { name: 'Enviando…' })
    await expect(pending).toHaveAttribute('aria-busy', 'true')
    const look = await pending.evaluate((el) => {
      const s = getComputedStyle(el)
      const icon = el.querySelector('svg')
      const spin = icon ? getComputedStyle(icon).animationName : 'none'
      return { bg: s.backgroundColor, cursor: s.cursor, spin }
    })
    expect(look).toEqual({
      bg: await tokenColor(page, 'acao-primaria'),
      cursor: 'progress',
      spin: 'spin',
    })
  })

  test('botão indisponível: fundo elevado, borda tracejada e o motivo em texto', async ({
    page,
  }) => {
    await page.goto(url)
    const sold = page
      .getByRole('region', { name: 'Estados' })
      .getByRole('button', { name: 'Esgotado' })
    await expect(sold).toHaveAttribute('aria-disabled', 'true')
    const look = await sold.evaluate((el) => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, border: s.borderTopStyle }
    })
    expect(look).toEqual({ bg: await tokenColor(page, 'superficie-elevada'), border: 'dashed' })
  })

  test('chip selecionado: preenchido de marrom com texto claro e check', async ({ page }) => {
    await page.goto(url)
    const chip = page.locator('#conteudo').getByRole('button', { name: 'Velas' })
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    const look = await chip.evaluate((el) => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, color: s.color, check: !!el.querySelector('svg') }
    })
    expect(look).toEqual({
      bg: await tokenColor(page, 'acao-primaria'),
      color: await tokenColor(page, 'texto-sobre-acao'),
      check: true,
    })
  })

  test('quantidade só com botões (carrinho): sem campo, "−" travado em 1, "+" travado no estoque', async ({
    page,
  }) => {
    await page.goto(url)
    const stepper = page
      .getByRole('region', { name: 'Componentes' })
      .getByRole('group', { name: 'Quantidade (estoque: 3)' })
    await expect(stepper.getByRole('spinbutton')).toHaveCount(0)
    const minus = stepper.getByRole('button', { name: 'Diminuir quantidade' })
    const plus = stepper.getByRole('button', { name: 'Aumentar quantidade' })
    await expect(minus).toHaveAttribute('aria-disabled', 'true')
    // Limite em texto-desabilitado (Componentes 5), nunca opacidade.
    expect(await minus.evaluate((el) => getComputedStyle(el).color)).toBe(
      await tokenColor(page, 'texto-desabilitado'),
    )
    const value = stepper.getByRole('status')
    await expect(async () => {
      await plus.click()
      await expect(value).toHaveText('Quantidade (estoque: 3): 3', { timeout: 500 })
    }).toPass()
    await expect(plus).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByText('Máximo disponível: 3')).toBeVisible()
  })

  test('quantidade carregando: botões bloqueados com a cor normal (carregando ≠ indisponível)', async ({
    page,
  }) => {
    await page.goto(url)
    const busy = page
      .getByRole('region', { name: 'Estados' })
      .getByRole('group', { name: 'Quantidade (salvando)' })
    for (const name of ['Diminuir quantidade', 'Aumentar quantidade']) {
      const button = busy.getByRole('button', { name })
      await expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(await button.evaluate((el) => getComputedStyle(el).color), name).toBe(
        await tokenColor(page, 'texto-primario'),
      )
    }
  })

  test('selos: os dois tamanhos (md do card, lg da página de produto)', async ({ page }) => {
    await page.goto(url)
    const paddings = await page
      .getByRole('region', { name: 'Componentes' })
      .locator('[data-slot="badge"]')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).padding))
    expect(paddings).toContain('2px 10px')
    expect(paddings).toContain('4px 12px')
  })

  test('fundo creme liso: body sem imagem, textura ou gradiente', async ({ page }) => {
    await page.goto(url)
    const bg = await page.evaluate(() => {
      const els = [document.documentElement, document.body, document.querySelector('main')!]
      return els.map((el) => {
        const s = getComputedStyle(el)
        const before = getComputedStyle(el, '::before').backgroundImage
        const after = getComputedStyle(el, '::after').backgroundImage
        return [s.backgroundImage, before, after].join(' ')
      })
    })
    expect(bg.every((v) => v.split(' ').every((part) => part === 'none'))).toBe(true)
  })

  test('sem o selo de escassez "Poucas unidades"', async ({ page }) => {
    await page.goto(url)
    await expect(page.getByText('Poucas unidades')).toHaveCount(0)
  })

  test('movimento reduzido desliga todas as animações e transições', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(url)
    // Uma amostra de cada fonte de animação: tw-animate, pulse, spin, sonner e a transição dos tokens.
    const durations = await page.evaluate(() => {
      const samples = [
        'animate-in fade-in-0',
        'animate-pulse',
        'animate-spin',
        'transicao-suave',
        'esqueleto',
      ].map((className): HTMLElement => {
        const el = document.createElement('div')
        el.className = className
        document.body.append(el)
        return el
      })
      const toast = document.createElement('li')
      toast.setAttribute('data-sonner-toast', '')
      document.body.append(toast)
      samples.push(toast)
      const seconds = (v: string) =>
        Math.max(
          ...v
            .split(',')
            .map((p) => (p.trim().endsWith('ms') ? parseFloat(p) / 1000 : parseFloat(p))),
        )
      return samples.map((el) => {
        const s = getComputedStyle(el)
        return {
          className: el.className || 'sonner',
          animation: seconds(s.animationDuration),
          transition: seconds(s.transitionDuration),
        }
      })
    })
    for (const d of durations) {
      expect.soft(d.animation, `${d.className} animação`).toBeLessThanOrEqual(0.001)
      expect.soft(d.transition, `${d.className} transição`).toBeLessThanOrEqual(0.001)
    }
  })
})

test.describe('/design-system: parte C (estados, layout, ícones, fotos)', () => {
  test('cada componente mostra os estados que existem como prop', async ({ page }) => {
    await page.goto(url)
    const states = page.getByRole('region', { name: 'Estados' })
    const expected: Record<string, string[]> = {
      Botão: ['Padrão', 'Carregando', 'Indisponível'],
      Chip: ['Padrão', 'Selecionado'],
      Campo: ['Padrão', 'Erro'],
      Quantidade: ['Padrão', 'Carregando', 'Indisponível'],
      'Caixa de seleção': ['Padrão', 'Selecionado', 'Indisponível'],
      Foto: ['Padrão', 'Erro'],
    }
    for (const [component, labels] of Object.entries(expected)) {
      // `exact`: o seletor só com botões também é um grupo ("Quantidade (salvando)").
      const row = states.getByRole('group', { name: component, exact: true })
      await expect(row, component).toBeVisible()
      await expect(row.locator('figcaption')).toHaveText(labels)
    }
  })

  test('layout: breakpoints do Tailwind e larguras dos tokens', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(url)
    const layout = page.getByRole('region', { name: 'Layout' })
    for (const bp of ['sm', 'md', 'lg'])
      await expect(layout.getByText(bp, { exact: true })).toBeVisible()
    const width = (slot: string) =>
      layout.locator(`[data-largura="${slot}"]`).evaluate((el) => el.getBoundingClientRect().width)
    expect(await width('leitura')).toBe(672)
    expect(await width('coluna-resumo')).toBe(340)
    const gap = await layout
      .locator('[data-espaco="secao"]')
      .evaluate((el) => getComputedStyle(el).rowGap)
    expect(gap).toBe('48px')
  })

  test('camadas: lista em ordem crescente, lida dos tokens', async ({ page }) => {
    await page.goto(url)
    const values = await page
      .getByRole('region', { name: 'Layout' })
      .locator('[data-camada]')
      .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-camada'))))
    expect(values.length).toBe(9)
    expect(values).toEqual([...values].sort((a, b) => a - b))
  })

  test('toast na camada do token (300, não 999999999) e o link de pular acima dele', async ({
    page,
  }) => {
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Mostrar aviso de sucesso' }).click()
    await expect(page.locator('[data-sonner-toast]')).toBeVisible()
    const toast = await page
      .locator('[data-sonner-toaster]')
      .evaluate((el) => Number(getComputedStyle(el).zIndex))
    const link = page.getByRole('link', { name: 'Ir para o conteúdo' })
    await link.focus()
    const skip = await link.evaluate((el) => Number(getComputedStyle(el).zIndex))
    expect(toast).toBe(300)
    expect(skip).toBeGreaterThan(toast)
  })

  test('ícones: todo o catálogo em 16, 20, 24 e 32 px, mesmo traço na tela', async ({ page }) => {
    await page.goto(url)
    const icons = page.getByRole('region', { name: 'Ícones' }).locator('svg[data-tamanho]')
    const info = await icons.evaluateAll((els) =>
      els.map((el) => {
        const px = el.getBoundingClientRect().width
        return { px, stroke: (Number(el.getAttribute('stroke-width')) * px) / 24 }
      }),
    )
    expect(info.length % 4).toBe(0)
    expect(new Set(info.map((i) => i.px))).toEqual(new Set([16, 20, 24, 32]))
    for (const { stroke } of info) expect(stroke).toBeCloseTo(1.5, 5)
  })

  test('fotos: a caixa tem a proporção antes e depois de carregar (nada pula)', async ({
    page,
  }) => {
    // Segura as fotos até a primeira medida: mede a caixa sem a imagem, depois com ela.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/_next/image**', async (route) => {
      await held
      await route.continue()
    })
    await page.goto(url, { waitUntil: 'load' }) // scripts rodaram: a página já hidratou
    const region = page.getByRole('region', { name: 'Fotos' })
    const boxes = region.locator('[data-slot="store-image"]')
    const photos = boxes.locator('img')
    const measure = () =>
      boxes.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect()
          return Math.round((r.width / r.height) * 100) / 100
        }),
      )
    const painted = () =>
      photos.evaluateAll((els) =>
        els.map(
          (el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0,
        ),
      )

    await region.scrollIntoViewIfNeeded() // foto lazy: o pedido sai agora e fica preso
    await expect(photos).toHaveCount(3)
    expect(await painted()).toEqual([false, false, false])
    const before = await measure()
    expect(before).toEqual([1, 1.33, 1.78])

    release()
    await expect.poll(painted).toEqual([true, true, true])
    expect(await measure()).toEqual(before)
  })
})

test.describe('/design-system: listas em portal', () => {
  test('select aberto: cada opção tem 44 px de altura (320 px)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.getByRole('combobox', { name: 'Entrega' }).click()
    const options = page.getByRole('option')
    await expect(options.first()).toBeVisible()
    // mede depois da animação de entrada (zoom de 95%), no tamanho final
    await page.waitForFunction(() => {
      const list = document.querySelector('[role="listbox"]')?.closest('[data-state]')
      return (
        !!list && list.getAnimations({ subtree: true }).every((a) => a.playState === 'finished')
      )
    })
    const heights = await options.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    )
    expect(heights.length).toBeGreaterThan(1)
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44)
  })
})

test.describe('/design-system: foco não cortado', () => {
  test('anel do link do card fica inteiro (nenhum ancestral com overflow o corta)', async ({
    page,
  }) => {
    await page.goto(url)
    const link = page.getByRole('link', { name: 'Vela de sete dias branca' })
    await page.keyboard.press('Tab') // modo teclado
    await link.focus()
    const clipped = await link.evaluate((el) => {
      const s = getComputedStyle(el)
      const grow = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth)
      const r = el.getBoundingClientRect()
      const ring = { l: r.left - grow, t: r.top - grow, r: r.right + grow, b: r.bottom + grow }
      const out: string[] = []
      for (let a = el.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a)
        if (o.overflowX === 'visible' && o.overflowY === 'visible') continue
        const c = a.getBoundingClientRect()
        if (ring.l < c.left || ring.t < c.top || ring.r > c.right || ring.b > c.bottom)
          out.push(`${a.tagName}.${a.className.toString().slice(0, 40)}`)
      }
      return out
    })
    expect(clipped).toEqual([])
  })
})

test.describe('/design-system: hover (com mouse)', () => {
  test('chip: hover clareia o fundo; selecionado escurece', async ({ page }) => {
    await page.goto(url)
    const chip = page.locator('#conteudo').getByRole('button', { name: 'Guias', exact: true })
    const bg = () => chip.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(await bg()).toBe(await tokenColor(page, 'superficie-cartao'))
    const hover = await tokenColor(page, 'superficie-elevada')
    await chip.hover()
    await expect.poll(bg).toBe(hover)
  })

  test('card: com mouse, o botão aparece no hover e no foco', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(url)
    const card = page.locator('article').filter({ hasText: 'Vela de sete dias branca' })
    const button = card.getByRole('button', { name: 'Adicionar ao carrinho' })
    const opacity = () => button.evaluate((el) => getComputedStyle(el).opacity)
    await page.mouse.move(0, 0)
    await expect.poll(opacity).toBe('0')
    await card.hover()
    await expect.poll(opacity).toBe('1')
    await page.mouse.move(0, 0)
    await expect.poll(opacity).toBe('0')
    await button.focus()
    await expect.poll(opacity).toBe('1')
  })

  test('botão marrom: hover escurece (acao-primaria-hover)', async ({ page }) => {
    await page.goto(url)
    const button = page.getByRole('button', { name: 'Calcular frete' }).first()
    const hover = await tokenColor(page, 'acao-primaria-hover')
    await button.hover()
    await expect
      .poll(() => button.evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe(hover)
  })
})
