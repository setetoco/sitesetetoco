import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const url = 'http://localhost:3000/design-system'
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
  test('axe sem violações (WCAG 2.2 AA)', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // Espera a hidratação: o screenshot do Playwright grava caret-color inline nos campos
    // e, se o React ainda estiver hidratando, acusa uma diferença que não é do app.
    await page.goto(url, { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible()

    // Só o conteúdo da página: header e rodapé ainda são do template e serão
    // refeitos na etapa 6 (violações registradas em docs/design-audit.md).
    const results = await new AxeBuilder({ page })
      .include('#conteudo')
      .withTags(WCAG_TAGS)
      .analyze()
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
    ).toEqual([])

    await scrollThrough(page)
    await page.screenshot({
      path: testInfo.outputPath('design-system-desktop.png'),
      fullPage: true,
    })
  })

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
    const small = await page.evaluate(async () => {
      const MIN = 44
      const selector =
        'a[href], button, input:not([type="hidden"]), select, textarea, [role="checkbox"], [role="combobox"], [tabindex]:not([tabindex="-1"])'
      const els = [...document.querySelectorAll<HTMLElement>(`#conteudo :is(${selector})`)]
      const out: string[] = []
      for (const el of els) {
        el.scrollIntoView({ block: 'center' })
        await new Promise((r) => requestAnimationFrame(() => r(null)))
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) continue
        const cx = r.left + r.width / 2
        const cy = r.top + r.height / 2
        // O toque acerta o controle (ou o rótulo ligado a ele)? Conta ::after e link esticado.
        const hits = (x: number, y: number) => {
          const hit = document.elementFromPoint(x, y)
          if (!hit) return false
          if (hit === el || el.contains(hit)) return true
          const label = hit.closest('label')
          return !!label && (label.control === el || label.contains(el))
        }
        // Área clicável real: varre 1 px por vez a partir do centro, nos dois eixos.
        const reach = (dx: number, dy: number) => {
          let d = 1
          while (d <= MIN && hits(cx + dx * d, cy + dy * d)) d++
          return d - 1
        }
        const width = reach(-1, 0) + reach(1, 0) + 1
        const height = reach(0, -1) + reach(0, 1) + 1
        if (width < MIN || height < MIN) {
          const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''
          out.push(`${el.tagName.toLowerCase()} "${name}": área clicável ${width}×${height}`)
        }
      }
      return out
    })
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
    const bottoms = await page
      .locator('#conteudo article')
      .evaluateAll((cards) =>
        cards.map((c) => Math.round(c.querySelector('.tnum')!.getBoundingClientRect().bottom)),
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
    const FOCUS = 'rgb(138, 99, 24)'
    const FOCUS_INVERSE = 'rgb(217, 166, 68)'
    const seen: string[] = []
    for (let i = 0; i < 60; i++) {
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
      if (!info || !info.inside) continue
      seen.push(info.id)
      expect.soft(info.style, info.id).toBe('solid')
      expect.soft(info.width, info.id).toBeGreaterThanOrEqual(2)
      expect.soft(info.color, info.id).toBe(info.dark ? FOCUS_INVERSE : FOCUS)
    }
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
    expect(ring).toEqual({ style: 'solid', width: 2, color: 'rgb(138, 99, 24)' })
  })

  test('campo com erro tem a mesma altura do campo normal', async ({ page }) => {
    await page.goto(url)
    const normal = await page.locator('#ds-email').boundingBox()
    const error = await page.locator('#ds-cep').boundingBox()
    expect(error?.height).toBe(normal?.height)
  })

  test('chip selecionado não muda de tamanho', async ({ page }) => {
    await page.goto(url)
    const candles = page.getByRole('button', { name: 'Velas' })
    const guides = page.getByRole('button', { name: 'Guias' })
    const before = await guides.boundingBox()
    await guides.click()
    await expect(guides).toHaveAttribute('aria-pressed', 'true')
    const after = await guides.boundingBox()
    expect(after?.height).toBe(before?.height)
    await expect(candles).toHaveAttribute('aria-pressed', 'false')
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
    expect(await color('light-panel')).toBe('rgb(74, 53, 39)') // acao-primaria
    expect(await color('dark-panel')).toBe('rgb(233, 200, 124)') // destaque-texto-inverso
  })

  test('no máximo 1 botão dourado (ação de compra) na tela', async ({ page }) => {
    await page.goto(url)
    const gold = await page
      .locator('#conteudo button, #conteudo a')
      .evaluateAll(
        (els) =>
          els.filter((el) => getComputedStyle(el).backgroundColor === 'rgb(192, 138, 45)').length,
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
    expect(look).toEqual({ bg: 'rgb(74, 53, 39)', cursor: 'progress', spin: 'spin' }) // acao-primaria
  })

  test('botão indisponível: fundo elevado, borda tracejada e o motivo em texto', async ({
    page,
  }) => {
    await page.goto(url)
    const sold = page
      .getByRole('region', { name: 'Botões' })
      .getByRole('button', { name: 'Esgotado' })
    await expect(sold).toHaveAttribute('aria-disabled', 'true')
    const look = await sold.evaluate((el) => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, border: s.borderTopStyle }
    })
    expect(look).toEqual({ bg: 'rgb(240, 234, 223)', border: 'dashed' }) // superficie-elevada
  })

  test('chip selecionado: preenchido de marrom com texto claro e check', async ({ page }) => {
    await page.goto(url)
    const chip = page.getByRole('button', { name: 'Velas' })
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    const look = await chip.evaluate((el) => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, color: s.color, check: !!el.querySelector('svg') }
    })
    expect(look).toEqual({ bg: 'rgb(74, 53, 39)', color: 'rgb(250, 247, 241)', check: true })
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
