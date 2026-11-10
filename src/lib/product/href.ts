/** Endereço da página do produto na loja (como `/categoria`). */
export const PRODUCT_PATH = '/produto'

/** O único construtor de link para a página do produto: `/produto/<slug>[?variacao=<valor>]`. */
export function productHref(slug: string, variacao?: string): string {
  const href = `${PRODUCT_PATH}/${encodeURIComponent(slug)}`
  return variacao ? `${href}?${new URLSearchParams({ variacao })}` : href
}
