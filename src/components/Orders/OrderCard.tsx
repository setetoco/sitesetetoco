import Link from 'next/link'

import { Price } from '@/components/store/Price'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/utilities/formatDateTime'
import type { MyOrderCard } from '@/lib/order/read'

import { ORDERS_COPY } from './copy'
import { LinkPending } from './LinkPending'
import { OrderThumb } from './OrderThumb'
import { SituationBadge } from './SituationBadge'

type Props = {
  order: MyOrderCard
  /** `h2` na lista de Meus pedidos; `h3` dentro da seção da Minha conta. */
  headingLevel?: 'h2' | 'h3'
}

/**
 * Um pedido na lista: o código, a data, o que foi comprado (o 1º produto e quantos outros), a
 * situação, quantos itens e o total, e o link para o pedido. Só o dado pronto da leitura do
 * servidor (`listMyOrders`): nada além do que aparece.
 */
export function OrderCard({ order, headingLevel: Heading = 'h2' }: Props) {
  const name = ORDERS_COPY.orderName(order.ref)
  const first = order.firstItem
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
        {first ? (
          <div className="flex items-center gap-3">
            <OrderThumb
              photo={first.photo}
              icon={first.categoryIcon}
              className="size-12 shrink-0"
            />
            <p className="min-w-0 break-words text-sm text-texto-primario">
              {ORDERS_COPY.products(first.title ?? ORDERS_COPY.unnamedItem, order.otherLines)}
            </p>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-texto-secundario">
          <SituationBadge situation={order.situation} />
          <span>{ORDERS_COPY.items(order.itemCount)}</span>
          {order.totalCents !== null ? (
            <span>
              {/* O leitor de tela diz o que é o valor: "2 itens", "Total pago R$ 118,50". */}
              <span className="sr-only">{ORDERS_COPY.detail.total} </span>
              <Price
                as="span"
                cents={order.totalCents}
                className="font-semiforte text-texto-primario"
              />
            </span>
          ) : null}
        </div>
      </div>
      <Button asChild variant="secondary" size="md" className="self-start sm:self-auto">
        <Link href={`/orders/${encodeURIComponent(order.ref)}`}>
          {ORDERS_COPY.view}
          <span className="sr-only"> {order.ref}</span>
          <LinkPending />
        </Link>
      </Button>
    </article>
  )
}
