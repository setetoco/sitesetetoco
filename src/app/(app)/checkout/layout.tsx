import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { CheckoutStateProvider } from '@/components/Checkout/CheckoutState'
import { Illustration } from '@/components/ui/illustration'

/** Nenhuma tela do checkout vai para a busca (dados de compra; sem valor para o Google). */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/**
 * O estado do checkout fica aqui: sobrevive à troca entre Entrega e Pagamento.
 * A marca-d'água do heptagrama (`body::after` de checkout-entrega.html: 520 px,
 * presa no canto de baixo à direita, opacidade 0,05) fica atrás das telas sem
 * token de camada: vem antes no DOM e as telas ficam numa caixa posicionada,
 * pintada depois dela. Decorativa: fora do leitor (`Illustration`) e do clique.
 */
export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return (
    <CheckoutStateProvider>
      <Illustration
        name="heptagram"
        size="watermark"
        className="pointer-events-none fixed -right-35 -bottom-35 size-130 text-texto-secundario opacity-5"
      />
      <div className="relative">{children}</div>
    </CheckoutStateProvider>
  )
}
