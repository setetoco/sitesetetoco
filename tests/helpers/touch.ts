import type { Locator, Page } from '@playwright/test'

/**
 * Elementos clicáveis dentro de `root` cuja área clicável real (medida com
 * elementFromPoint a partir do centro) é menor que 44 × 44 px (WCAG 2.5.8 e
 * docs/04-frontend/acessibilidade.md, Acessibilidade 3). Vazio = tudo certo.
 */
export function smallTouchTargets(page: Page, root = '#conteudo'): Promise<string[]> {
  return page.evaluate(async (root) => {
    const MIN = 44
    // Inclui papéis que ainda não existem na vitrine (rádio da variação, etapa 8): a regra já vale.
    const selector =
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="radio"], [role="checkbox"], [role="combobox"], [role="option"], [tabindex]:not([tabindex="-1"])'
    const els = [...document.querySelectorAll<HTMLElement>(`${root} :is(${selector})`)]
    const out: string[] = []
    const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
    const same = (a: DOMRect, b: DOMRect) =>
      a.width === b.width && a.height === b.height && a.top === b.top && a.left === b.left
    /**
     * Caixa do elemento depois de parar de mudar: igual por dois quadros seguidos, maior
     * que 1×1 e sem animação/transição em curso (limite de 30 quadros, ~0,5 s; sem
     * estabilizar, devolve a última medida, e a regra dos 44 px decide).
     */
    const stableRect = async (el: HTMLElement) => {
      let prev = el.getBoundingClientRect()
      for (let i = 0; i < 30; i++) {
        await nextFrame()
        const cur = el.getBoundingClientRect()
        if (same(cur, prev) && cur.width > 1 && cur.height > 1 && el.getAnimations().length === 0) {
          return cur
        }
        prev = cur
      }
      return prev
    }
    for (const el of els) {
      // Fora do toque e do leitor de tela: o espelho que o Radix põe ao lado do checkbox dentro
      // de um <form> não é alvo (o alvo é o botão, medido como os outros).
      if (
        el.getAttribute('aria-hidden') === 'true' &&
        getComputedStyle(el).pointerEvents === 'none'
      ) {
        continue
      }
      el.scrollIntoView({ block: 'center' })
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      let r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      // Link ou botão que só aparece com foco ("Ir para o conteúdo" é sr-only até o Tab):
      // mede focado, como a pessoa o vê. Campo sr-only (rádio das abas) segue medido pelo rótulo.
      const focusOnly = r.width <= 1 && r.height <= 1 && !(el instanceof HTMLInputElement)
      if (focusOnly) {
        // Com movimento reduzido o tokens.css põe `transition-duration: 0.01ms !important`
        // em tudo, então o estilo de foco (padding, fundo…) vira uma transição que só
        // termina um ou mais quadros depois do focus(); nesse meio-tempo o link mede sem o
        // padding (134×24 em vez de 176×48) e a varredura dava 89×24. Sem transição o estilo
        // de foco aplica na hora; a espera abaixo é a segurança para qualquer outro atraso.
        el.style.setProperty('transition', 'none', 'important')
        el.focus()
        r = await stableRect(el)
      }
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
      if (focusOnly) {
        el.blur()
        el.style.removeProperty('transition')
      }
    }
    return out
  }, root)
}

/**
 * Quantos elementos dentro de `root` passam da borda direita (de `root`, ou do ancestral
 * `boundary` que corta o que sobra). 0 = nada cortado nem empurrando a página.
 */
export function overflowingRight(root: Locator, boundary?: string): Promise<number> {
  return root.evaluate((element, boundary) => {
    const edge = (boundary ? element.closest(boundary)! : element).getBoundingClientRect().right
    return Array.from(element.querySelectorAll('*')).filter(
      (child) => child.getBoundingClientRect().right > edge + 1,
    ).length
  }, boundary)
}
