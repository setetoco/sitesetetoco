'use client'

import type { Cart } from '@/payload-types'

/**
 * As chaves do carrinho no `localStorage` do plugin de e-commerce (a padrão,
 * `defaultLocalStorage.key`, com o id; e o segredo do carrinho de convidado; o projeto não
 * as muda).
 */
const CART_KEYS = ['cart', 'cart_secret'] as const

/** O id do carrinho que o navegador guarda agora. Nenhum, ou `localStorage` bloqueado: `null`. */
function savedCartID(): string | null {
  try {
    return localStorage.getItem('cart')
  } catch {
    return null
  }
}

/** A chave do navegador é de outro carrinho que não o `cartID`? Sem chave nenhuma: não. */
export function anotherCartSaved(cartID: Cart['id']): boolean {
  const saved = savedCartID()
  return saved !== null && saved !== String(cartID)
}

/**
 * Tira o carrinho `cartID` só deste navegador: o do banco fica, e o servidor não é chamado.
 * As chaves só saem se ainda são as dele. As abas dividem o `localStorage`: a aba que ainda
 * tem o carrinho comprado na memória não apaga o carrinho novo que outra aba montou.
 */
export function removeCartKeys(cartID: Cart['id']) {
  if (savedCartID() !== String(cartID)) return
  for (const key of CART_KEYS) {
    try {
      localStorage.removeItem(key)
    } catch {
      // bloqueado: não há o que apagar
    }
  }
}

/**
 * O endereço desta página, para abri-la de novo numa carga nova (`loadWithoutCart`). Sem a
 * âncora (`#conteudo`, do "Ir para o conteúdo"): com ela, o navegador só rolaria até lá.
 */
export const samePage = () => location.pathname + location.search

/**
 * A página que a cliente já pediu numa carga nova (`openFresh`, `openLinkFresh`) e ainda não abriu
 * (a rede lenta). Volta a `null` quando esta página sai (guardada pelo navegador e aberta de novo
 * pelo histórico, ela não está mais saindo) e quando a carga do último clique falha sem sair dela:
 * a cliente parou a carga, ou o endereço não abriu página. Esse aviso (`navigateerror`) só vem onde
 * o navegador tem a Navigation API; sem ela, a carga nova segue a página pedida.
 */
let leavingTo: string | null = null
/** Quantos cliques de saída: só o aviso do último vale. */
let leaves = 0

/** Abre `url` numa carga nova e guarda a saída (`leavingTo`). */
function leave(url: string) {
  const turn = ++leaves
  leavingTo = url
  location.assign(url)
  // Depois do `assign`: o clique novo corta a carga do anterior, e o navegador avisa o corte pelo
  // mesmo `navigateerror`, dentro do `assign`. A cliente continua saindo, pelo clique novo.
  const stay = () => {
    if (turn === leaves) leavingTo = null
  }
  window.addEventListener('pagehide', stay, { once: true })
  if (typeof navigation !== 'undefined') {
    navigation.addEventListener('navigateerror', stay, { once: true })
  }
}

/**
 * Abre `url` numa carga nova da página, depois de as chaves do carrinho `cartID` saírem
 * (`removeCartKeys`): o provider do plugin, que guarda o carrinho na memória e regrava as
 * chaves quando o id dele muda, começa sem ele. A leitura do carrinho que chegar antes de a
 * página sair regravaria as chaves: elas saem de novo ao sair (também só se forem as dele).
 *
 * Com a cliente já saindo por um clique, a carga nova é a da página que ela pediu (a recarga desta
 * venceria o clique e a traria de volta à Confirmação), numa entrada nova do histórico, como o
 * clique: o "Voltar" traz esta página.
 */
export function loadWithoutCart(url: string, cartID: Cart['id']) {
  window.addEventListener('pagehide', () => removeCartKeys(cartID), { once: true })
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a carga nova é de propósito (o roteador manteria o carrinho da memória)
  if (leavingTo !== null) location.assign(leavingTo)
  else location.replace(url)
}

/** O aviso do carrinho já comprado: o mesmo texto do servidor (`PURCHASED`, `amount.ts`). */
export const PURCHASED_CART = 'Este carrinho já foi comprado.'

/** A marca do aviso a mostrar na carga nova, depois da saída (some ao fechar a aba). */
const NOTICE_KEY = 'cart_purchased_notice'

/**
 * A página deve avisar que o carrinho já foi comprado? Vale uma vez: a leitura apaga a
 * marca. `sessionStorage` bloqueado: não.
 */
export function takePurchasedCartNotice(): boolean {
  try {
    const noticed = sessionStorage.getItem(NOTICE_KEY) !== null
    if (noticed) sessionStorage.removeItem(NOTICE_KEY)
    return noticed
  } catch {
    return false
  }
}

/**
 * O carrinho de convidado `cartID`, já comprado, sai deste navegador e `url` abre numa carga
 * nova, sem ele, com o aviso marcado (`sessionStorage` bloqueado: sai do mesmo jeito, só sem
 * o aviso). Quem decide quando e para onde é o vigia da loja (`PurchasedCartWatch`).
 *
 * O navegador já guarda outro carrinho (montado noutra aba depois de o comprado sair de lá):
 * nada sai e nada é avisado; a página só recarrega no lugar, para mostrar o carrinho atual
 * em vez do comprado que esta aba tinha na memória. Sem chave nenhuma não é "outro
 * carrinho": é o comprado, que já saiu (noutra aba) ou cujas chaves o plugin ainda vai
 * regravar (no dev, o StrictMode as apaga ao montar; a saída da página as tira).
 *
 * Devolve se a carga nova foi pedida (`false`: o navegador não deixou apagar as chaves).
 */
export function leavePurchasedCart(cartID: Cart['id'], url: string): boolean {
  if (anotherCartSaved(cartID)) {
    loadWithoutCart(samePage(), cartID)
    return true
  }
  removeCartKeys(cartID)
  // O navegador não deixou apagar as chaves: recarregar traria o mesmo carrinho comprado de
  // volta, sem fim. A página fica, sem aviso marcado; as telas seguem sem as linhas dele e,
  // no prazo da saída (30 s), mostram o erro com "recarregar" (`useCartState`).
  if (savedCartID() === String(cartID)) return false
  try {
    sessionStorage.setItem(NOTICE_KEY, '1')
  } catch {
    // bloqueado: o carrinho sai sem o aviso
  }
  loadWithoutCart(url, cartID)
  return true
}

/**
 * A carga nova da saída já pedida passa a abrir `url`: o cliente navegou pela loja antes de
 * ela acontecer. Só o endereço muda; as chaves e o aviso são os da saída.
 */
export const redirectExit = (url: string) => location.replace(url)

type LinkClick = {
  preventDefault: () => void
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/** O clique que abre `url` numa carga nova da página, em vez de pelo roteador. */
const openFresh = (url: string) => (event: LinkClick) => {
  // Com tecla de atalho o clique é do navegador (aba ou janela nova, já uma carga nova).
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  // Carga nova de propósito: o roteador manteria o carrinho da memória.
  leave(url)
}

/**
 * O clique do "Voltar ao carrinho" que o pagamento mostra quando o servidor recusa o
 * carrinho (já comprado, ou um item mudou): abre o `/carrinho` numa carga nova, em vez de
 * pelo roteador. O carrinho é lido do servidor de novo, e o já comprado sai com o aviso
 * (`PurchasedCartWatch`); pelo roteador, se a releitura do painel falhou, o `/carrinho`
 * mostraria as linhas compradas que ainda estão na memória, sem aviso.
 */
export const openCartFresh = openFresh('/carrinho')

/**
 * O clique do "Voltar à loja" da Confirmação quando o carrinho não pôde ser lido de novo
 * depois do `pago`: a loja abre numa carga nova, pelo mesmo motivo.
 */
export const openShopFresh = openFresh('/')

/**
 * O "Continuar comprando" do topo da Confirmação: o carrinho pago pode ainda estar na memória
 * (a tela não conseguiu lê-lo de novo), então a loja abre numa carga nova, sempre.
 */
export const openCatalogFresh = openFresh('/shop')

/**
 * O clique num link da loja dentro de uma área (`onClickCapture`): abre o destino numa carga
 * nova, como `openFresh`, para os links que a área não monta (os das políticas, do painel). Na
 * captura, antes do `Link` do Next, que vê o `preventDefault` e não navega. O destino é o que o
 * navegador resolve (o painel aceita o endereço inteiro da própria loja, e o `Link` o trata como
 * interno). Aba nova, download, tecla de atalho, outro botão do mouse, link de fora e a âncora
 * na mesma página ficam com o navegador.
 */
export function openLinkFresh(event: LinkClick & { button: number; target: EventTarget }) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const anchor = event.target instanceof Element ? event.target.closest('a') : null
  if (!anchor?.hasAttribute('href')) return
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
  let url: URL
  try {
    url = new URL(anchor.href)
  } catch {
    return
  }
  if (url.origin !== location.origin) return
  const path = `${url.pathname}${url.search}`
  // A âncora na mesma página (também o `#` vazio, que o `url.hash` não mostra) não sai dela.
  if (anchor.href.includes('#') && path === `${location.pathname}${location.search}`) return
  event.preventDefault()
  leave(`${path}${url.hash}`)
}
