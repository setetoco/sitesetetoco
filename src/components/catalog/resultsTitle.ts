/**
 * Título dos resultados: a página põe `id={RESULTS_TITLE_ID}` e `tabIndex={-1}`
 * nele. Fora de um arquivo `'use client'` para o servidor ler o valor.
 */
export const RESULTS_TITLE_ID = 'resultados-titulo'

/** Rola até o topo dos resultados e leva o foco ao título (troca de página, gaveta aplicada). */
export function focusResultsTitle() {
  const title = document.getElementById(RESULTS_TITLE_ID)
  if (!title) return
  title.scrollIntoView({ block: 'start' })
  title.focus({ preventScroll: true })
}
