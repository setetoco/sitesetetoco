'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'

type Props = {
  productId: number
  /** Variação escolhida; sem variação, vai só o produto. */
  variantId?: number
  /** Sem estoque ou sem variação à venda: "Esgotado", bloqueado e focável. */
  soldOut: boolean
}

/**
 * Botão de compra da página do produto (dourado: o único da tela). Fica em
 * `pending` até o `addItem` voltar: clique duplo manda um pedido só. O erro ao
 * falhar entra na etapa 9 (carrinho).
 */
export function AddToCart({ productId, variantId, soldOut }: Props) {
  const { addItem } = useCart()
  const [pending, setPending] = useState(false)

  async function add() {
    setPending(true)
    try {
      await addItem({ product: productId, variant: variantId })
      toast.success('Item adicionado ao carrinho.')
    } finally {
      setPending(false)
    }
  }

  return (
    <Button
      variant="highlight"
      size="lg"
      aria-disabled={soldOut || undefined}
      pending={pending}
      onClick={add}
      className="w-full"
    >
      {soldOut ? (
        'Esgotado'
      ) : (
        <>
          <Icon name="cart" />
          Adicionar ao carrinho
        </>
      )}
    </Button>
  )
}
