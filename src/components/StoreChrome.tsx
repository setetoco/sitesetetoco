'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  header: ReactNode
  footer: ReactNode
  checkoutHeader: ReactNode
  checkoutFooter: ReactNode
  children: ReactNode
}

/** Brilho dourado do topo (`body` de checkout-entrega.html), opaco: a cor com transparência não passa no gate. */
const CHECKOUT_BACKGROUND =
  'bg-radial-[900px_420px_at_18%_-8%] from-superficie-elevada to-superficie-base to-60%'

/** `/checkout` e tudo abaixo dele (não `/checkoutx`). */
export const isCheckoutPath = (pathname: string) =>
  pathname === '/checkout' || pathname.startsWith('/checkout/')

/** A Confirmação e o que vem abaixo dela (`/checkout/confirmacao/<referência>`). */
export const isConfirmationPath = (pathname: string) =>
  pathname.startsWith('/checkout/confirmacao/')

/**
 * Troca a moldura pelo caminho, sem mover as rotas: no checkout, o cabeçalho
 * e o rodapé mínimos (sem menu, busca nem mini-carrinho); no resto, os da
 * loja. As molduras chegam prontas do servidor (props). O `<main>` é o mesmo
 * nos dois casos e fica no mesmo lugar: o link "Ir para o conteúdo" sempre
 * acha `#conteudo`. As duas molduras vão no HTML de toda página e só uma
 * aparece: no checkout, a da loja pesa cerca de 8 KB comprimidos (medido em
 * 05/12/2026 no dev, com o catálogo de teste: 18,7 → 10,6 KB sem ela). Aceito;
 * medir de novo com o menu real.
 */
export function StoreChrome({ header, footer, checkoutHeader, checkoutFooter, children }: Props) {
  const checkout = isCheckoutPath(usePathname())

  return (
    <>
      {checkout ? checkoutHeader : header}
      <main
        id="conteudo"
        tabIndex={-1}
        className={cn('flex-1 focus:outline-none', checkout && CHECKOUT_BACKGROUND)}
      >
        {children}
      </main>
      {checkout ? checkoutFooter : footer}
    </>
  )
}
