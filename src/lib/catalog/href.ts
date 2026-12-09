/** Endereço da página da categoria na loja (como `/produto`). */
export const CATEGORY_PATH = '/categoria'

/** O único construtor de link para a página da categoria: `/categoria/<slug>`. */
export function categoryHref(slug: string): string {
  return `${CATEGORY_PATH}/${encodeURIComponent(slug)}`
}
