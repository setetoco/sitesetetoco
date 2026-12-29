'use client'

import { EmptyState } from '@/components/store/EmptyState'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'

/** Texto para a cliente (aprovado pelo dono), igual na tela e na região viva. */
export const CART_JOIN_ERROR =
  'Não conseguimos levar agora para o carrinho da sua conta os itens que você escolheu antes de entrar.'
export const CART_JOIN_RETRY = 'Tentar de novo'

/**
 * O checkout não conseguiu juntar à conta o carrinho escolhido antes de entrar
 * (`useGuestCartResume` em `failed`): o aviso e o "Tentar de novo", no lugar da etapa. Nunca o
 * carrinho vazio: os itens existem, só não entraram. O aviso entra no lugar do esqueleto sem ação
 * da cliente: a região viva o diz. Enquanto tenta de novo (`retrying`), a tela fica no lugar, com
 * o botão ocupado: o foco não sai dele, e a falha que se repete é dita de novo.
 */
export function CartJoinError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <>
      <LoadingAnnouncer label={retrying ? undefined : CART_JOIN_ERROR} />
      <EmptyState
        icon="alert"
        title={CART_JOIN_ERROR}
        action={
          <Button variant="primary" size="md" pending={retrying} onClick={onRetry}>
            {CART_JOIN_RETRY}
          </Button>
        }
      />
    </>
  )
}
