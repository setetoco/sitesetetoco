import type { Metadata } from 'next'

import { PaymentStep } from '@/components/Checkout/PaymentStep'
import { turnstileSiteKey } from '@/lib/turnstile'

/**
 * `/checkout/pagamento` (spec "Telas" 11, 12, 14 e 15). O carrinho e o estado do
 * checkout só existem no navegador: a tela inteira é o `PaymentStep`. Daqui vai só a
 * chave pública do Turnstile (nunca o segredo de `turnstileEnv`).
 */
export default function Pagamento() {
  return <PaymentStep turnstileSiteKey={turnstileSiteKey()} />
}

export const metadata: Metadata = {
  title: 'Pagamento — Finalizar compra',
}
