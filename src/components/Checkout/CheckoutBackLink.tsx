'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import type { ReactNode } from 'react'

import { openCatalogFresh, openShopFresh } from '@/components/Cart/purchasedCart'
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

/**
 * O logo do topo do checkout, para a página inicial. Na Confirmação, numa carga nova, como o
 * "Continuar comprando" e o "Voltar à loja": pelo roteador, se a tela não conseguiu ler o
 * carrinho de novo depois do `pago`, a loja mostraria as linhas pagas que ainda estão na
 * memória. A carga nova lê o carrinho do servidor, e o comprado sai do navegador.
 */
export function CheckoutLogoLink({
  label,
  className,
  children,
}: {
  label: string
  className: string
  children: ReactNode
}) {
  const confirmation = isConfirmationPath(usePathname())
  return (
    <Link
      href="/"
      aria-label={label}
      onClick={confirmation ? openShopFresh : undefined}
      className={className}
    >
      {children}
    </Link>
  )
}
