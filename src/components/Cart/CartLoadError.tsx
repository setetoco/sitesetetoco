'use client'

import type { ComponentProps } from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'

/** O aviso, igual na tela e na região viva. */
const TITLE = 'Não foi possível carregar o seu carrinho.'

/**
 * O carrinho salvo não chegou no prazo (`useCartState` em `error`; spec
 * "Carregando"): o aviso e o "Tentar de novo", iguais na página `/carrinho`, no
 * mini-carrinho e nas telas do checkout. Nunca "vazio" (seria aviso falso). O aviso
 * entra no lugar do esqueleto sem ação do cliente: a região viva o diz uma vez.
 */
export function CartLoadError({
  as,
  className,
}: Pick<ComponentProps<typeof EmptyState>, 'as' | 'className'>) {
  return (
    <>
      <LoadingAnnouncer label={TITLE} />
      <EmptyState
        as={as}
        icon="alert"
        title={TITLE}
        className={className}
        action={
          // Recarregar é o único jeito de buscar de novo o carrinho do convidado.
          <Button variant="primary" size="md" onClick={() => location.reload()}>
            Tentar de novo
          </Button>
        }
      />
    </>
  )
}
