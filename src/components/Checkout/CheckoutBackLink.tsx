'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { openCatalogFresh } from '@/components/Cart/purchasedCart'
import { isConfirmationPath } from '@/components/StoreChrome'
import { Icon } from '@/components/ui/icon'

/** Link sobre o marrom (`.ck-header .back`), com alvo de 44 px. */
const backLink =
  'flex min-h-11 items-center gap-1.5 rounded-controle text-sm text-texto-inverso underline-offset-4 hover:underline'

/**
 * A saída do topo do checkout: "Voltar ao carrinho" na Entrega e no Pagamento; na
 * Confirmação, qualquer que seja o estado, "Continuar comprando" leva à loja (decisão do
 * dono, 07/12/2026), numa carga nova: o carrinho pago pode ainda estar na memória.
 */
export function CheckoutBackLink() {
  const confirmation = isConfirmationPath(usePathname())
  return (
    <Link
      href={confirmation ? '/shop' : '/carrinho'}
      onClick={confirmation ? openCatalogFresh : undefined}
      className={backLink}
    >
      <Icon name="arrowLeft" className="shrink-0" />
      {confirmation ? 'Continuar comprando' : 'Voltar ao carrinho'}
    </Link>
  )
}
