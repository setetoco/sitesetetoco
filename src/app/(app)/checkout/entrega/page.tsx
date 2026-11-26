import type { Metadata } from 'next'

import { DeliveryStep } from '@/components/Checkout/DeliveryStep'

/**
 * `/checkout/entrega` (spec "Telas" 11–14). O carrinho e o estado do checkout
 * só existem no navegador: a tela inteira é o `DeliveryStep`.
 */
export default function Entrega() {
  return <DeliveryStep />
}

export const metadata: Metadata = {
  title: 'Entrega — Finalizar compra',
}
