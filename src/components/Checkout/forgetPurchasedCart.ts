import {
  hasGuestCart,
  loadWithoutCart,
  removeCartKeys,
  samePage,
} from '@/components/Cart/purchasedCart'
import type { Cart } from '@/payload-types'

/**
 * A marca das compras já tratadas neste navegador: as últimas `MARK_LIMIT`, numa chave só do
 * `localStorage` (vale em qualquer aba e depois de fechar o navegador). De cada compra fica
 * só um resumo curto da referência (`purchaseMark`), nunca ela: a referência é a chave da
 * Confirmação e do estado da compra, e o navegador pode ser de mais gente.
 */
const MARK_KEY = 'checkout_forgotten_carts'
const MARK_LIMIT = 50
const MARK_FORMAT = /^[0-9a-z]{11}$/

/** FNV-1a de 32 bits do texto, a partir de `seed`. */
function fnv1a(text: string, seed: number): number {
  let hash = seed
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * O resumo da referência que a marca guarda: 11 letras e números (52 bits de dois FNV-1a),
 * o mesmo para a mesma referência, sem caminho de volta a ela. Não é segredo nem assinatura:
 * só distingue as compras deste navegador (duas iguais por acaso: a 2ª só não é limpa aqui,
 * e o vigia da loja tira o carrinho comprado do mesmo jeito).
 */
export function purchaseMark(reference: string): string {
  const a = fnv1a(reference, 0x811c9dc5).toString(36).padStart(7, '0')
  const b = (fnv1a(reference, 0x01234567) >>> 12).toString(36).padStart(4, '0')
  return a + b
}

/**
 * As marcas guardadas. `localStorage` bloqueado ou marca ilegível: nenhuma. Só o que tem o
 * formato da marca: a referência inteira que uma versão anterior guardou aqui é descartada
 * (e sai do navegador na próxima gravação).
 */
function markedReferences(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(MARK_KEY) ?? '[]')
    return Array.isArray(saved)
      ? saved.filter((item): item is string => typeof item === 'string' && MARK_FORMAT.test(item))
      : []
  } catch {
    return []
  }
}

function mark(purchase: string, marked: string[]) {
  try {
    localStorage.setItem(MARK_KEY, JSON.stringify([...marked, purchase].slice(-MARK_LIMIT)))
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
 * Uma vez por compra: a compra é marcada antes da limpeza, e a marcada não faz nada (sem a
 * marca, reabrir esta Confirmação limparia de novo o estado do checkout, já de outra compra).
 *
 * Com carrinho de convidado (`guestAtLoad`: havia o segredo ao abrir a tela; ou há agora),
 * recarrega a própria página (`loadWithoutCart`: o provider do plugin começa sem o comprado).
 * Depois da recarga o comprado não está no navegador, e nada recarrega (nenhum laço).
 *
 * Cliente logado (o carrinho da conta, sem segredo): só as chaves e o estado, sem recarga
 * (ao abrir, o plugin busca o carrinho aberto da conta, o da sobra se houver, D-0049; a revisão
 * desta tela é da parte 4, P-1149).
 */
export function forgetPurchasedCart(
  reference: string,
  cartID: Cart['id'],
  clearCheckout: () => void,
  guestAtLoad: boolean,
) {
  const marked = markedReferences()
  const purchase = purchaseMark(reference)
  if (marked.includes(purchase)) return
  mark(purchase, marked)
  const guest = guestAtLoad || hasGuestCart()
  removeCartKeys(cartID)
  clearCheckout()
  if (!guest) return
  loadWithoutCart(samePage(), cartID)
}
