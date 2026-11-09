/**
 * Seção dos resultados: a página põe `id={RESULTS_ID}` na `<section>` (alvo do
 * foco, com anel visível) e `id={RESULTS_TITLE_ID}` no título que dá nome a
 * ela. Fora de um arquivo `'use client'` para o servidor ler os valores.
 */
export const RESULTS_ID = 'resultados'
export const RESULTS_TITLE_ID = 'resultados-titulo'

/**
 * Solta o `tabindex` quando o foco sai da seção para outro lugar da página.
 * `focusout` borbulha: o de um link da paginação (dentro da seção) perdendo o
 * foco para ela não conta. Trocar de janela ou aba também dispara `focusout`,
 * mas sem `relatedTarget` e com o documento inteiro sem foco: aí o foco volta
 * à seção ao voltar, e soltar o `tabindex` mandaria o leitor de tela ao body.
 */
function release(this: HTMLElement, event: FocusEvent) {
  if (event.target !== this) return
  if (event.relatedTarget === null && !document.hasFocus()) return
  this.removeAttribute('tabindex')
  this.removeEventListener('focusout', release)
}

/** Nada focado (o elemento ativado saiu da página): o leitor de tela fica sem posição. */
export const focusLost = () =>
  document.activeElement === null || document.activeElement === document.body

/**
 * Rola até o topo dos resultados e leva o foco à seção (troca de página, gaveta
 * aplicada, chip removido). O `tabindex` entra só aqui e sai no `focusout`
 * (`release`): fixo no HTML, o clique do mouse no vão da lista focaria a seção
 * e acenderia o anel (`focus:`, escolhido para o foco por script) em volta de tudo.
 */
export function focusResults() {
  const results = document.getElementById(RESULTS_ID)
  if (!results) return
  results.scrollIntoView({ block: 'start' })
  results.tabIndex = -1
  results.addEventListener('focusout', release)
  results.focus({ preventScroll: true })
}
