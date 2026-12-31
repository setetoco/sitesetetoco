import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { signedInOrLogin } from '@/components/Account/pageSetup'
import { Pagination } from '@/components/catalog/Pagination'
import { ORDERS_COPY } from '@/components/Orders/copy'
import { OrderCard } from '@/components/Orders/OrderCard'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { pageTitle } from '@/lib/catalog/pageSetup'
import { listMyOrders } from '@/lib/order/read'
import { PageOwner } from '@/providers/Auth/PageOwner'

/** O número da página no endereço (`?pagina=2`); ausente ou torto, a 1ª. */
const PAGE_PARAM = 'pagina'

function pageOf(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1
  return typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : null
}

const hrefFor = (page: number) => (page === 1 ? '/orders' : `/orders?${PAGE_PARAM}=${page}`)

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/**
 * Meus pedidos (parte 5 do checkout, passo 7): os pedidos da conta, do mais novo para o mais
 * antigo, 10 por página, lidos por `listMyOrders` (filtro pela conta, dado pronto). Sem login,
 * "Entrar" e volta. Falha do banco sobe para a tela de erro (`error.tsx`), nunca "sem pedidos"
 * (P-1142). Página que não existe: 404.
 */
export default async function OrdersPage({ searchParams }: Props) {
  const page = pageOf((await searchParams)[PAGE_PARAM])
  const { payload, user } = await signedInOrLogin(page && page > 1 ? hrefFor(page) : '/orders')
  if (page === null) notFound()
  const result = await listMyOrders(payload, user.id, page)
  if (page > result.totalPages) notFound()

  return (
    <div className="flex flex-col gap-6">
      <PageOwner account={user.id} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-semiforte leading-titulo text-texto-primario sm:text-3xl">
          {ORDERS_COPY.title}
        </h1>
        {result.totalPages > 1 ? (
          <p className="text-sm text-texto-secundario">
            {ORDERS_COPY.pageOf(result.page, result.totalPages)}
          </p>
        ) : null}
      </div>

      {result.pedidos.length === 0 ? (
        <EmptyState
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
        <ul className="flex flex-col gap-4">
          {result.pedidos.map((order) => (
            <li key={order.ref}>
              <OrderCard order={order} />
            </li>
          ))}
        </ul>
      )}

      <Pagination page={result.page} pageCount={result.totalPages} hrefFor={hrefFor} />
    </div>
  )
}

/**
 * O título da aba diz a página ("Meus pedidos – página 2"), pela regra do catálogo: o Next só
 * anuncia a troca de página ao leitor de tela quando o título muda. Página torta dá 404 na página;
 * aqui, o título da 1ª. Fora do Google pelo layout da conta (NOINDEX).
 */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const page = pageOf((await searchParams)[PAGE_PARAM]) ?? 1
  return { title: { absolute: pageTitle(ORDERS_COPY.title, page) } }
}
