/**
 * As chaves do carrinho no `localStorage` do plugin de e-commerce (a padrão,
 * `defaultLocalStorage.key`, e o segredo do carrinho de convidado; o projeto não as muda).
 */
const CART_KEYS = ['cart', 'cart_secret'] as const

/** O navegador guarda um carrinho de convidado (o segredo dele)? `localStorage` bloqueado: não. */
export function hasGuestCart(): boolean {
  try {
    return localStorage.getItem('cart_secret') !== null
  } catch {
    return false
  }
}

function removeCartKeys() {
  for (const key of CART_KEYS) {
    try {
      localStorage.removeItem(key)
    } catch {
      // bloqueado: não há o que apagar
    }
  }
}

/**
 * O carrinho comprado sai só deste navegador (spec "Telas" 17): o do banco fica, marcado
 * como comprado. Nunca chama o servidor (o `clearCart` do plugin chama; o `clearSession`
 * zera também o login). Tira as chaves do carrinho e limpa o estado do checkout.
 *
 * Com carrinho de convidado (`guestAtLoad`: havia o segredo ao abrir a tela; ou há agora),
 * recarrega a própria página: o provider do plugin, que guarda o carrinho na memória e
 * regrava as chaves quando o id dele muda, começa sem carrinho. A leitura do carrinho que
 * chegar depois disto regravaria as chaves: elas saem de novo ao sair da página. Depois da
 * recarga não há segredo, e nada recarrega (nenhum laço).
 *
 * Cliente logado (o carrinho da conta, sem segredo): só as chaves e o estado, sem recarga
 * (ao abrir, o plugin buscaria o mesmo carrinho da conta de novo; a mescla é da etapa 13).
 */
export function forgetPurchasedCart(clearCheckout: () => void, guestAtLoad: boolean) {
  const guest = guestAtLoad || hasGuestCart()
  removeCartKeys()
  clearCheckout()
  if (!guest) return
  window.addEventListener('pagehide', removeCartKeys, { once: true })
  // Sem a âncora (`#conteudo`, do "Ir para o conteúdo"): com ela, o navegador só rolaria até lá.
  location.replace(location.pathname + location.search)
}
