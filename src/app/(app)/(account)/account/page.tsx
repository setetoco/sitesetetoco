import type { Metadata } from 'next'
import Link from 'next/link'

import { AccountSettings } from '@/components/Account/AccountSettings'
import { signedInOrLogin } from '@/components/Account/pageSetup'
import { ORDERS_COPY } from '@/components/Orders/copy'
import { OrderCard } from '@/components/Orders/OrderCard'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { listMyOrders } from '@/lib/order/read'
import { PageOwner } from '@/providers/Auth/PageOwner'

/** Quantos pedidos o resumo da Minha conta mostra. */
const RECENT = 3

/**
 * Minha conta: os dados da conta e os últimos pedidos (parte 5 do checkout, passo 7), pela mesma
 * leitura de Meus pedidos. Falha do banco sobe para a tela de erro, nunca "sem pedidos".
 */
export default async function AccountPage() {
  const { payload, user } = await signedInOrLogin('/account')
  // Só os que o resumo mostra: a leitura busca as tentativas e as fotos de cada pedido lido.
  const { pedidos: recent, total } = await listMyOrders(payload, user.id, 1, RECENT)

  return (
    <>
      <PageOwner account={user.id} />
      {/* Só o que a tela usa: a conta inteira iria no HTML da página. */}
      <AccountSettings account={{ id: user.id, name: user.name, email: user.email }} />

      <section aria-labelledby="ultimos-pedidos" className="flex flex-col gap-4">
        <h2
          id="ultimos-pedidos"
          className="font-display text-xl font-semiforte leading-titulo text-texto-primario sm:text-2xl"
        >
          {ORDERS_COPY.recent.title}
        </h2>
        {recent.length === 0 ? (
          <EmptyState
            as="h3"
            title={ORDERS_COPY.empty.title}
            action={
              <Button asChild variant="primary" size="md">
                <Link href="/shop">{ORDERS_COPY.empty.action}</Link>
              </Button>
            }
          >
            {ORDERS_COPY.empty.text}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-4">
              {recent.map((order) => (
                <li key={order.ref}>
                  <OrderCard order={order} headingLevel="h3" />
                </li>
              ))}
            </ul>
            {total > RECENT ? (
              <Button asChild variant="link" size="md" className="self-start">
                <Link href="/orders">{ORDERS_COPY.recent.all}</Link>
              </Button>
            ) : null}
          </>
        )}
      </section>
    </>
  )
}

// Fora do Google pelo layout da conta (NOINDEX).
export const metadata: Metadata = { title: 'Minha conta' }
