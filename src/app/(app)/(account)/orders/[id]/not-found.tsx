import Link from 'next/link'

import { ORDERS_COPY } from '@/components/Orders/copy'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'

/**
 * O pedido que não existe e o de outra conta: a mesma tela (controle de acesso de Meus pedidos),
 * dentro da conta, com o menu do layout e o caminho de volta para a lista. A aba diz "Meus
 * pedidos" (o `generateMetadata` da página, que vale também no 404): nunca o código que veio
 * no endereço. Fora do Google pelo layout da conta (NOINDEX), e o Next põe o noindex do 404.
 */
export default function OrderNotFound() {
  return (
    <EmptyState
      as="h1"
      icon="search"
      title={ORDERS_COPY.detail.notFound}
      action={
        <Button asChild variant="primary" size="md">
          <Link href="/orders">{ORDERS_COPY.detail.back}</Link>
        </Button>
      }
    />
  )
}
