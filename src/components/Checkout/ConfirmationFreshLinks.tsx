'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { openLinkFresh } from '@/components/Cart/purchasedCart'
import { isConfirmationPath } from '@/components/StoreChrome'

/**
 * Na Confirmação, os links da loja aqui dentro abrem numa carga nova (`openLinkFresh`), como o
 * logo, o "Continuar comprando" e o "Voltar à loja": se a tela não conseguiu ler o carrinho de
 * novo depois do `pago`, pelo roteador a loja mostraria as linhas pagas que ainda estão na
 * memória. Nas outras telas do checkout, nada muda.
 */
export function ConfirmationFreshLinks({ children }: { children: ReactNode }) {
  const confirmation = isConfirmationPath(usePathname())
  return (
    <div className="contents" onClickCapture={confirmation ? openLinkFresh : undefined}>
      {children}
    </div>
  )
}
