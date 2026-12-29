import { forgetPendingSignUp } from '@/components/Account/pendingSignUp'
import { forgetCheckoutOfOthers, forgetStoredCheckout } from '@/components/Checkout/CheckoutState'
import type { User } from '@/payload-types'

/** A última saída que esta aba já viu. */
const SEEN_KEY = 'conta_saida_vista'

/** A aba já conferiu o que guarda contra a saída `last` (`lastSignOut`). */
export function noteSignOutSeen(last: string): void {
  try {
    sessionStorage.setItem(SEEN_KEY, last)
  } catch {
    // Bloqueado: a aba também não guarda nada.
  }
}

/** Alguém saiu depois da última conferência desta aba? */
function newSignOut(last: string): boolean {
  try {
    return (sessionStorage.getItem(SEEN_KEY) ?? '') !== last
  } catch {
    return true
  }
}

/**
 * O servidor disse quem está logado (`account`): a Entrega que outra pessoa deixou nesta aba sai. Sem conta,
 * só sai se houve um "Sair" que a aba ainda não viu: a sessão que venceu a guarda para a mesma conta que volta.
 * O cadastro que esperava o código nesta aba (`pendingSignUp`) é de uma visitante: sai nos dois casos.
 *
 * `last`: a última saída (`lastSignOut`) de antes da pergunta ao servidor; a que vier com ela no ar é conferida
 * na próxima.
 */
export function forgetDataOfOthers(account: User['id'] | null, last: string): void {
  if (account !== null) {
    forgetCheckoutOfOthers(account)
    forgetPendingSignUp()
  } else if (newSignOut(last)) {
    forgetStoredCheckout()
    forgetPendingSignUp()
  }
}
