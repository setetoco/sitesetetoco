/**
 * Seção dos resultados: a página põe `id={RESULTS_ID}` e `tabIndex={-1}` na
 * `<section>` (alvo do foco, com anel visível) e `id={RESULTS_TITLE_ID}` no
 * título que dá nome a ela. Fora de um arquivo `'use client'` para o servidor
 * ler os valores.
 */
export const RESULTS_ID = 'resultados'
export const RESULTS_TITLE_ID = 'resultados-titulo'

/** Rola até o topo dos resultados e leva o foco à seção (troca de página, gaveta aplicada). */
export function focusResults() {
  const results = document.getElementById(RESULTS_ID)
  if (!results) return
  results.scrollIntoView({ block: 'start' })
  results.focus({ preventScroll: true })
}
