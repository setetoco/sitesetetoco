/**
 * Seção dos resultados: a página põe `id={RESULTS_ID}` na `<section>` (alvo do
 * foco, com anel visível) e `id={RESULTS_TITLE_ID}` no título que dá nome a
 * ela. Fora de um arquivo `'use client'` para o servidor ler os valores.
 */
export const RESULTS_ID = 'resultados'
export const RESULTS_TITLE_ID = 'resultados-titulo'

/**
 * Rola até o topo dos resultados e leva o foco à seção (troca de página, gaveta
 * aplicada, chip removido). O `tabindex` entra só aqui e sai no `blur`: fixo
 * no HTML, o clique do mouse no vão da lista focaria a seção e acenderia o
 * anel (`focus:`, escolhido para o foco por script) em volta de tudo.
 */
export function focusResults() {
  const results = document.getElementById(RESULTS_ID)
  if (!results) return
  results.scrollIntoView({ block: 'start' })
  results.tabIndex = -1
  results.addEventListener('blur', () => results.removeAttribute('tabindex'), { once: true })
  results.focus({ preventScroll: true })
}
