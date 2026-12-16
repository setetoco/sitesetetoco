import type { Payload } from 'payload'

/**
 * O pedido veio de outro site (D-0052): uma página de fora postando numa rota da conta. Vale o
 * `Sec-Fetch-Site` do navegador: só `same-origin` (a própria loja) ou `none` (nunca de outra
 * página); um subdomínio (`same-site`) não é a loja. Sem ele (navegador antigo), a `Origin`,
 * contra a lista `csrf` do Payload (o `serverURL` sempre está nela). Sem nenhum dos dois (fora
 * de navegador), não é de outro site.
 */
export function fromForeignSite(payload: Payload, request: { headers: Headers }): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site) return site !== 'same-origin' && site !== 'none'
  const origin = request.headers.get('origin')
  return Boolean(origin) && !payload.config.csrf.includes(origin!)
}
