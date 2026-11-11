'use client'

import type { ComponentProps } from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * O carrinho salvo não chegou no prazo (`useCartState` em `error`; spec
 * "Carregando"): o aviso e o "Tentar de novo", iguais na página `/carrinho` e
 * no mini-carrinho. Nunca "vazio" (seria aviso falso).
 */
export function CartLoadError({
  as,
  className,
}: Pick<ComponentProps<typeof EmptyState>, 'as' | 'className'>) {
  return (
    <EmptyState
      as={as}
      icon="alert"
      title="Não foi possível carregar o seu carrinho."
      className={className}
      action={
        // Recarregar é o único jeito de buscar de novo o carrinho do convidado.
        <Button variant="primary" size="md" onClick={() => location.reload()}>
          Tentar de novo
        </Button>
      }
    />
  )
}
