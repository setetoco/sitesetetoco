import { onTestFinished, vi } from 'vitest'

/**
 * Regra do navegador que o jsdom não tem: se um `blur` leva o foco a outro
 * lugar, o `focus()` que provocou esse `blur` é abandonado e o foco fica onde o
 * `blur` o pôs (o jsdom segue e foca o alvo do `focus()` assim mesmo). Medido no
 * Chromium, no e2e do carrinho: o sonner (1.7 e 2) devolve o foco no `blur` do aviso.
 *
 * Aqui o `focus()` de fora roda como no jsdom e, se outro `focus()` pousou
 * durante ele, o foco volta para onde esse outro o pôs: o fim é o do navegador.
 * Vale até o fim do teste.
 */
export function browserDropsFocusStolenOnBlur() {
  const focus = HTMLElement.prototype.focus
  let running = false
  let stolenBy: Element | null = null
  const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options,
  ) {
    if (running) {
      focus.call(this, options)
      if (document.activeElement === this) stolenBy = document.activeElement
      return
    }
    running = true
    stolenBy = null
    try {
      focus.call(this, options)
    } finally {
      running = false
    }
    if (stolenBy) focus.call(stolenBy)
  })
  onTestFinished(() => spy.mockRestore())
}
