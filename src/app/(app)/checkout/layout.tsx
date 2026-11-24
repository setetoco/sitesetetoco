import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'

/** Nenhuma tela do checkout vai para a busca (dados de compra; sem valor para o Google). */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/** O estado do checkout fica aqui: sobrevive à troca entre Entrega e Pagamento. */
export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return <CheckoutStateProvider>{children}</CheckoutStateProvider>
}
