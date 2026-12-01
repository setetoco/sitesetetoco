import type { Metadata } from 'next'

import { PaymentStep } from '@/components/Checkout/PaymentStep'

/**
 * `/checkout/pagamento` (spec "Telas" 11, 12, 14 e 15). O carrinho e o estado do
 * checkout só existem no navegador: a tela inteira é o `PaymentStep`.
 */
export default function Pagamento() {
  return <PaymentStep />
}

export const metadata: Metadata = {
  title: 'Pagamento — Finalizar compra',
}
