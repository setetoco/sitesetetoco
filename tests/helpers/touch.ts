import type { Page } from '@playwright/test'

/**
 * Elementos clicáveis dentro de `root` cuja área clicável real (medida com
 * elementFromPoint a partir do centro) é menor que 44 × 44 px (WCAG 2.5.8 e
 * docs/design.md). Vazio = tudo certo.
 */
export function smallTouchTargets(page: Page, root = '#conteudo'): Promise<string[]> {
  return page.evaluate(async (root) => {
    const MIN = 44
    // Inclui papéis que ainda não existem na vitrine (rádio da variação, etapa 8): a regra já vale.
    const selector =
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="radio"], [role="checkbox"], [role="combobox"], [tabindex]:not([tabindex="-1"])'
    const els = [...document.querySelectorAll<HTMLElement>(`${root} :is(${selector})`)]
    const out: string[] = []
    for (const el of els) {
      el.scrollIntoView({ block: 'center' })
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      let r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      // Link ou botão que só aparece com foco ("Ir para o conteúdo" é sr-only até o Tab):
      // mede focado, como a pessoa o vê. Campo sr-only (rádio das abas) segue medido pelo rótulo.
      const focusOnly = r.width <= 1 && r.height <= 1 && !(el instanceof HTMLInputElement)
      if (focusOnly) {
        el.focus()
        await new Promise((r) => requestAnimationFrame(() => r(null)))
        r = el.getBoundingClientRect()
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
      if (focusOnly) el.blur()
    }
    return out
  }, root)
}
