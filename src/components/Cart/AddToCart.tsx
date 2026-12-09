'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { stockKeyOf, totalsByStockKey } from '@/lib/cart/rules'
import type { Cart } from '@/payload-types'

import { addButtonProps } from './itemAdded'
import { useCartActions } from './useCartActions'

type Props = {
  productId: number
  /** Variação escolhida; sem variação, vai só o produto. */
  variantId?: number
  /** Estoque da variação escolhida ou, sem variação, do produto. */
  inventory: number
  /** Sem estoque ou sem variação à venda: "Esgotado", bloqueado e focável. */
  soldOut: boolean
}

/**
 * Botão de compra da página do produto (dourado: o único da tela). Adiciona pelas
 * ações do carrinho (`useCartActions`): elas conferem pelo próprio carrinho se o
 * item entrou e dão o aviso de sucesso ou de erro. Fica em `pending` enquanto a
 * ação está na fila ou em andamento: clique duplo manda um pedido só.
 *
 * Quem impede pôr no carrinho mais do que há em estoque é este botão (a
 * validação do carrinho do plugin está desligada; o servidor recusa pelo gancho
 * de estoque): com todo o estoque deste item já no carrinho, pela mesma conta do
 * carrinho (`totalsByStockKey`), bloqueia e diz o motivo.
 *
 * Sem JavaScript não há carrinho (ele fica no navegador): no lugar do botão, o
 * aviso do `<noscript>`. Esgotado segue "Esgotado" (ligar o JavaScript não
 * deixaria comprar).
 */
export function AddToCart({ productId, variantId, inventory, soldOut }: Props) {
  const cart = useCart().cart as Cart | undefined
  const { add, pending } = useCartActions()
  const item = { product: productId, variant: variantId }

  const inCart = totalsByStockKey(cart?.items ?? []).get(stockKeyOf(item)) ?? 0
  const allInCart = !soldOut && inCart >= inventory

  return (
    <>
      {soldOut ? null : (
        <noscript>
          <p className="rounded-controle bg-superficie-elevada px-6 py-3 text-center text-base text-texto-secundario">
            Ative o JavaScript para comprar.
          </p>
        </noscript>
      )}
      <Button
        variant="highlight"
        size="lg"
        aria-disabled={soldOut || allInCart || undefined}
        pending={pending}
        onClick={() => void add(item)}
        {...addButtonProps(!soldOut && !allInCart)}
        className={soldOut ? 'w-full' : 'w-full noscript:hidden'}
      >
        {soldOut ? (
          'Esgotado'
        ) : allInCart ? (
          'Todo o estoque já está no carrinho'
        ) : (
          <>
            <Icon name="cart" />
            Adicionar ao carrinho
          </>
        )}
      </Button>
    </>
  )
}
