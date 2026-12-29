import { lastSignOut } from '@/components/Account/signOutRequest'

/** Texto para a cliente (aprovado pelo dono). */
export const SESSION_ENDED = 'A sua sessão terminou. Entre de novo para continuar a compra.'

/** O que o aparelho guardava quando a página abriu. */
let atLoad: { accountCart: boolean; signOut: string } | undefined

/** A chave `cart` do plugin sem o segredo, que só o carrinho de convidado tem: é o de uma conta. */
function savedAccountCart(): boolean {
  try {
    return localStorage.getItem('cart') !== null && localStorage.getItem('cart_secret') === null
  } catch {
    return false
  }
}

/**
 * A página abriu com o carrinho de uma conta salvo no aparelho, e ninguém saiu pelo "Sair" desde
 * então? Para quem o servidor diz que é visitante, é a sessão que acabou: os itens seguem na
 * conta, e o checkout pede para entrar de novo em vez de dizer que o carrinho está vazio.
 *
 * Lido na 1ª pergunta da carga (a guarda do checkout, ao montar) e guardado: logo depois o plugin
 * descarta a chave do carrinho que o visitante não consegue ler. Por isso só vale na página do
 * checkout que recarregou; quem chega a ela por dentro da loja já passou pelo carrinho.
 */
export function sessionEnded(): boolean {
  if (typeof window === 'undefined') return false
  atLoad ??= { accountCart: savedAccountCart(), signOut: lastSignOut() }
  return atLoad.accountCart && lastSignOut() === atLoad.signOut
}

/** Só para os testes: cada um começa como uma carga nova. */
export function resetEndedSession(): void {
  atLoad = undefined
}
