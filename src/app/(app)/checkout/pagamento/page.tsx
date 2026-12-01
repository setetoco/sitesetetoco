import type { Metadata } from 'next'

import { PaymentStep } from '@/components/Checkout/PaymentStep'
import { mercadoPagoPublicKey } from '@/lib/mercadoPagoPublicKey'
import { turnstileSiteKey } from '@/lib/turnstile'

/**
 * `/checkout/pagamento` (spec "Telas" 11, 12, 14 e 15). O carrinho e o estado do
 * checkout só existem no navegador: a tela inteira é o `PaymentStep`. Daqui vão só as
 * chaves públicas: a do Turnstile (nunca o segredo de `turnstileEnv`) e a do Mercado
 * Pago (o SDK do cartão; conferida na subida; vazia fora de produção, o Cartão mostra a
 * falha e o Pix segue).
 */
export default function Pagamento() {
  return (
    <PaymentStep
      turnstileSiteKey={turnstileSiteKey()}
      mercadoPagoPublicKey={mercadoPagoPublicKey()}
    />
  )
}

export const metadata: Metadata = {
  title: 'Pagamento — Finalizar compra',
}
