'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useEffect } from 'react'
import { Chip } from '@/components/store/Chip'
import { EmptyState } from '@/components/store/EmptyState'
import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { toast } from '@/components/ui/sonner'
import { toCartLines, cartSummary, itemsLabel } from '@/lib/cart/lines'
import type { Cart } from '@/payload-types'

import { CartLine } from './CartLine'
import { CartLoadError } from './CartLoadError'
import { CartSummary, CartSummarySkeleton } from './CartSummary'
import { PURCHASED_CART, takePurchasedCartNotice, usePurchasedCartExit } from './purchasedCart'
import { ShippingCalculator } from './ShippingCalculator'
import { useCartActions } from './useCartActions'
import { useCartRemoval } from './useCartRemoval'
import { useShippingQuote } from './useShippingQuote'

type CategoryLink = { title: string; href: string }

/** Carrinho vazio (`.cart-empty` de carrinho.html): o próximo passo são as categorias. */
function EmptyCart({ categories }: { categories: CategoryLink[] }) {
  return (
    <EmptyState
      title="Seu carrinho está vazio"
      action={
        <ul className="flex max-w-140 flex-wrap justify-center gap-2">
          {categories.map(({ title, href }) => (
            <li key={href}>
              <Chip asChild>
                <Link href={href}>{title}</Link>
              </Chip>
            </li>
          ))}
        </ul>
      }
    >
      Comece pelo que o seu congá pede — firmas, guias, velas e tudo para as suas oferendas.
    </EmptyState>
  )
}

/**
 * A grade da página: a lista e o resumo do pedido (embaixo no celular; coluna ao
 * lado a partir de `lg`, na largura do token `coluna-resumo`, 340 px, a mesma do
 * checkout; o protótipo do carrinho usa 360). O esqueleto usa a mesma grade e
 * as mesmas caixas da lista e do resumo: nada muda de lugar quando o carrinho chega.
 */
const COLUMNS_CLASS = 'grid items-start gap-8 lg:grid-cols-tarefa-resumo'
const LIST_CLASS =
  'min-w-0 overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao'

/** Uma linha falsa com as caixas da `CartLine` da página (foto de 68/84 px, textos, quantidade). */
function SkeletonLine() {
  return (
    <li className="grid grid-cols-[4.25rem_1fr] gap-4 border-b border-borda-padrao p-3.5 last:border-b-0 md:grid-cols-[5.25rem_1fr_auto] md:p-4.5">
      <div className="esqueleto aspect-square rounded-controle" />
      <div className="flex flex-col gap-2 py-0.5">
        <span className="esqueleto h-2.5 w-16 rounded-miudo" />
        <span className="esqueleto h-4 w-3/4 rounded-miudo" />
        <span className="esqueleto h-3 w-1/2 rounded-miudo" />
      </div>
      <div className="col-span-2 flex justify-between gap-3 md:col-span-1 md:flex-col md:items-end">
        <span className="esqueleto h-4 w-20 rounded-miudo" />
        <span className="esqueleto h-11 w-30 rounded-controle" />
      </div>
    </li>
  )
}

/**
 * Esqueleto enquanto o carrinho salvo chega (spec "Carregando"; docs/design.md
 * Estados 13): anuncia "Carregando…" uma vez (`LoadingAnnouncer`) e os blocos
 * ficam ocultos do leitor.
 */
function CartSkeleton() {
  return (
    <div data-slot="cart-skeleton">
      <LoadingAnnouncer />
      <div className={COLUMNS_CLASS}>
        <ul aria-hidden className={LIST_CLASS}>
          <SkeletonLine />
          <SkeletonLine />
        </ul>
        <CartSummarySkeleton />
      </div>
    </div>
  )
}

/**
 * A página do carrinho (carrinho.html): título com a contagem, e o carrinho pelo
 * estado (o `state` do `useCartActions`, o `useCartState`): esqueleto, vazio,
 * erro ou as linhas. Sem JavaScript
 * não há carrinho (ele fica no navegador): o aviso do `<noscript>` toma o lugar
 * do esqueleto.
 *
 * Remover: aviso com "Desfazer", o item volta no lugar e o foco vai ao nome da
 * linha ao lado, senão ao h1 (`useCartRemoval`, o mesmo do mini-carrinho).
 *
 * O carrinho de convidado já comprado sai do navegador e a página recarrega
 * (`usePurchasedCartExit`; o esqueleto enquanto isso, nunca as linhas dele). Na carga
 * nova, daqui ou da guarda do checkout, o carrinho vazio e o aviso "Este carrinho já foi
 * comprado.", uma vez.
 */
export function CartPage({ categories }: { categories: CategoryLink[] }) {
  const cart = useCart().cart as Cart | undefined
  const actions = useCartActions()
  const leaving = usePurchasedCartExit(cart)
  const state = leaving ? 'loading' : actions.state
  const lines = toCartLines(cart, actions.stock)
  const { shown, listRef, headingRef, onRemoved } = useCartRemoval(lines, actions)
  const { count, subtotalCents, canCheckout } = cartSummary(shown)
  // Cota só as linhas vendáveis; recota quando elas mudam (spec do frete, "Como funciona" 5).
  const shippingQuote = useShippingQuote(shown)

  // Saindo, a marca do aviso acabou de ser gravada: quem a lê é a carga nova.
  useEffect(() => {
    if (!leaving && takePurchasedCartNotice()) toast.error(PURCHASED_CART)
  }, [leaving])

  return (
    <>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl"
        >
          Seu carrinho
        </h1>
        <p aria-live="polite" className="text-sm text-texto-secundario">
          {state === 'ready' && count > 0 ? itemsLabel(count) : null}
        </p>
      </div>

      <noscript>
        <p className="rounded-cartao bg-superficie-elevada px-6 py-10 text-center text-base text-texto-secundario">
          Ative o JavaScript para ver o seu carrinho.
        </p>
      </noscript>

      <div className="noscript:hidden">
        {state === 'loading' ? <CartSkeleton /> : null}
        {state === 'empty' ? <EmptyCart categories={categories} /> : null}
        {state === 'error' ? <CartLoadError /> : null}
        {state === 'ready' ? (
          <div className={COLUMNS_CLASS}>
            <ul ref={listRef} aria-label="Itens do carrinho" className={LIST_CLASS}>
              {shown.map((line, index) => (
                <CartLine
                  key={line.id}
                  line={line}
                  index={index}
                  actions={actions}
                  onRemoved={onRemoved}
                />
              ))}
            </ul>
            <CartSummary
              subtotalCents={subtotalCents}
              canCheckout={canCheckout}
              pending={actions.pending}
              shipping={shippingQuote.shipping}
              calculator={(lockedReasonId) => (
                <ShippingCalculator quote={shippingQuote} lockedReasonId={lockedReasonId} />
              )}
            />
          </div>
        ) : null}
      </div>
    </>
  )
}
