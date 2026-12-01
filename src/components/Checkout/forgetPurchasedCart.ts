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
 * O carrinho comprado sai só deste navegador (spec "Telas" 17), ao ver a compra `reference`
 * paga: o do banco fica, marcado como comprado. Nunca chama o servidor (o `clearCart` do
 * plugin chama; o `clearSession` zera também o login). Tira as chaves do carrinho e limpa o
 * estado do checkout.
 *
 * Uma vez por compra: a referência é marcada antes da limpeza, e a marcada não faz nada. O
 * estado segue `pago` para sempre: sem a marca, voltar a esta Confirmação (pelo histórico,
 * pelo link ou com F5) apagaria o carrinho novo, ainda não comprado.
 *
 * Com carrinho de convidado (`guestAtLoad`: havia o segredo ao abrir a tela; ou há agora),
 * recarrega a própria página: o provider do plugin, que guarda o carrinho na memória e
 * regrava as chaves quando o id dele muda, começa sem carrinho. A leitura do carrinho que
 * chegar depois disto regravaria as chaves: elas saem de novo ao sair da página. Depois da
 * recarga a referência está marcada, e nada recarrega (nenhum laço).
 *
 * Cliente logado (o carrinho da conta, sem segredo): só as chaves e o estado, sem recarga
 * (ao abrir, o plugin buscaria o mesmo carrinho da conta de novo; a mescla é da etapa 13).
 */
export function forgetPurchasedCart(
  reference: string,
  clearCheckout: () => void,
  guestAtLoad: boolean,
) {
  const marked = markedReferences()
  if (marked.includes(reference)) return
  mark(reference, marked)
  const guest = guestAtLoad || hasGuestCart()
  removeCartKeys()
  clearCheckout()
  if (!guest) return
  window.addEventListener('pagehide', removeCartKeys, { once: true })
  // Sem a âncora (`#conteudo`, do "Ir para o conteúdo"): com ela, o navegador só rolaria até lá.
  location.replace(location.pathname + location.search)
}
