'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import { idOf } from '@/lib/product/stock'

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
 * Botão de compra da página do produto (dourado: o único da tela). Fica em
 * `pending` até o `addItem` voltar: clique duplo manda um pedido só. Se o
 * `addItem` falhar, avisa o erro (nunca o sucesso); o erro que o próprio plugin
 * engole fica para a etapa 9 (carrinho).
 * Quem impede pôr no carrinho mais do que há em estoque é este botão (a
 * validação do carrinho do plugin está desligada): com todo o estoque deste
 * produto (e desta variação) já no carrinho, bloqueia e diz o motivo.
 */
export function AddToCart({ productId, variantId, inventory, soldOut }: Props) {
  const { addItem, cart } = useCart()
  const [pending, setPending] = useState(false)

  // O carrinho vem com as relações populadas ou só com os ids: `idOf` lê os dois.
  const inCart = (cart?.items ?? [])
    .filter((item) => idOf(item.product) === productId && idOf(item.variant) === variantId)
    .reduce((total, item) => total + item.quantity, 0)
  const allInCart = !soldOut && inCart >= inventory

  async function add() {
    setPending(true)
    try {
      await addItem({ product: productId, variant: variantId })
      toast.success('Item adicionado ao carrinho.')
    } catch {
      toast.error('Não foi possível adicionar ao carrinho. Tente de novo.')
    } finally {
      setPending(false)
    }
  }

  return (
    <Button
      variant="highlight"
      size="lg"
      aria-disabled={soldOut || allInCart || undefined}
      pending={pending}
      onClick={add}
      className="w-full"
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
  )
}
