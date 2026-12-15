import Link from 'next/link'

import { Price } from '@/components/store/Price'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/utilities/formatDateTime'
import type { MyOrderCard } from '@/lib/order/read'

import { ORDERS_COPY } from './copy'
import { SituationBadge } from './SituationBadge'

type Props = {
  order: MyOrderCard
  /** `h2` na lista de Meus pedidos; `h3` dentro da seção da Minha conta. */
  headingLevel?: 'h2' | 'h3'
}

/**
 * Um pedido na lista: o código, a data, a situação, quantos itens e o total, e o link para o
 * pedido. Só o dado pronto da leitura do servidor (`listMyOrders`): nada além do que aparece.
 */
export function OrderCard({ order, headingLevel: Heading = 'h2' }: Props) {
  const name = ORDERS_COPY.orderName(order.ref)
  return (
    <article className="flex flex-col gap-4 rounded-cartao border border-borda-padrao bg-superficie-cartao p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 flex-col gap-2">
        <Heading className="font-display text-lg font-semiforte leading-titulo break-words text-texto-primario">
          {name}
        </Heading>
        <p className="text-sm text-texto-secundario">
          <time dateTime={order.createdAt}>
            {formatDateTime({ date: order.createdAt, options: { dateStyle: 'long' } })}
          </time>
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-texto-secundario">
          <SituationBadge situation={order.situation} />
          <span>{ORDERS_COPY.items(order.itemCount)}</span>
          {order.totalCents !== null ? (
            <Price
              as="span"
              cents={order.totalCents}
              className="font-semiforte text-texto-primario"
            />
          ) : null}
        </div>
      </div>
      <Button asChild variant="secondary" size="md" className="self-start sm:self-auto">
        <Link href={`/orders/${encodeURIComponent(order.ref)}`}>
          {ORDERS_COPY.view}
          <span className="sr-only"> {order.ref}</span>
        </Link>
      </Button>
    </article>
  )
}
