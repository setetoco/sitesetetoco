import { hasGuestCart, loadWithoutCart, removeCartKeys } from '@/components/Cart/purchasedCart'
import type { Cart } from '@/payload-types'

/**
 * A marca das compras já tratadas neste navegador: as últimas `MARK_LIMIT` referências, numa
 * chave só do `localStorage` (vale em qualquer aba e depois de fechar o navegador).
 */
const MARK_KEY = 'checkout_forgotten_carts'
const MARK_LIMIT = 10

/** As referências marcadas. `localStorage` bloqueado ou marca ilegível: nenhuma. */
function markedReferences(): unknown[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(MARK_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function mark(reference: string, marked: unknown[]) {
  try {
    localStorage.setItem(MARK_KEY, JSON.stringify([...marked, reference].slice(-MARK_LIMIT)))
  } catch {
    // bloqueado ou cheio: a limpeza segue, sem a marca
  }
}

/**
 * O carrinho comprado `cartID` sai só deste navegador (spec "Telas" 17), ao ver a compra
 * `reference` paga: o do banco fica, marcado como comprado. Quem chama já conferiu que o
 * carrinho do navegador é o comprado (`purchasedAt`; `ConfirmationView`): o de outra compra
 * nunca chega aqui. Nunca chama o servidor (o `clearCart` do plugin chama; o `clearSession`
 * zera também o login). Tira as chaves do carrinho e limpa o estado do checkout.
 *
 * As chaves só saem se ainda são as do `cartID` (`removeCartKeys`): com as de um carrinho
 * novo, montado noutra aba, nada sai, e a recarga mostra o carrinho atual.
 *
 * Uma vez por compra: a referência é marcada antes da limpeza, e a marcada não faz nada (o
 * carrinho da conta volta comprado a cada carga: sem a marca, reabrir esta Confirmação
 * limparia de novo o estado do checkout).
 *
 * Com carrinho de convidado (`guestAtLoad`: havia o segredo ao abrir a tela; ou há agora),
 * recarrega a própria página (`loadWithoutCart`: o provider do plugin começa sem o comprado).
 * Depois da recarga o comprado não está no navegador, e nada recarrega (nenhum laço).
 *
 * Cliente logado (o carrinho da conta, sem segredo): só as chaves e o estado, sem recarga
 * (ao abrir, o plugin buscaria o mesmo carrinho da conta de novo; a mescla é da etapa 13).
 */
export function forgetPurchasedCart(
  reference: string,
  cartID: Cart['id'],
  clearCheckout: () => void,
  guestAtLoad: boolean,
) {
  const marked = markedReferences()
  if (marked.includes(reference)) return
  mark(reference, marked)
  const guest = guestAtLoad || hasGuestCart()
  removeCartKeys(cartID)
  clearCheckout()
  if (!guest) return
  // Sem a âncora (`#conteudo`, do "Ir para o conteúdo"): com ela, o navegador só rolaria até lá.
  loadWithoutCart(location.pathname + location.search, cartID)
}
