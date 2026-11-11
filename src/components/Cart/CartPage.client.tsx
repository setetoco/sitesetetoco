'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { Chip } from '@/components/store/Chip'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { toCartLines, cartSummary } from '@/lib/cart/lines'
import type { Cart } from '@/payload-types'

import { CartLine } from './CartLine'
import { CartSummary, CartSummarySkeleton } from './CartSummary'
import { useCartActions } from './useCartActions'
import { useCartRemoval } from './useCartRemoval'
import { useCartState } from './useCartState'

const countLabel = (count: number) => (count === 1 ? '1 item' : `${count} itens`)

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
 * lado a partir de `lg`). O esqueleto usa a mesma grade e as mesmas caixas da
 * lista e do resumo: nada muda de lugar quando o carrinho chega.
 */
const COLUMNS_CLASS = 'grid items-start gap-8 lg:grid-cols-[1fr_22.5rem]'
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
 * Estados 13): anuncia "Carregando…" uma vez (a região nasce vazia e o texto
 * entra depois de montar; sem `aria-busy`, que cala o anúncio) e os blocos ficam
 * ocultos do leitor.
 */
function CartSkeleton() {
  const [announced, setAnnounced] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setAnnounced('Carregando…'), 0)
    return () => clearTimeout(id)
  }, [])
  return (
    <div data-slot="cart-skeleton">
      <span role="status" className="sr-only">
        {announced}
      </span>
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
 * estado (`useCartState`): esqueleto, vazio, erro ou as linhas. Sem JavaScript
 * não há carrinho (ele fica no navegador): o aviso do `<noscript>` toma o lugar
 * do esqueleto.
 *
 * Remover: aviso com "Desfazer", o item volta no lugar e o foco vai ao nome da
 * linha ao lado, senão ao h1 (`useCartRemoval`, o mesmo do mini-carrinho).
 */
export function CartPage({ categories }: { categories: CategoryLink[] }) {
  const cart = useCart().cart as Cart | undefined
  const { state } = useCartState()
  const actions = useCartActions()
  const lines = toCartLines(cart, actions.stock)
  const { shown, listRef, headingRef, onRemoved } = useCartRemoval(lines, actions)
  const { count, subtotalCents, canCheckout } = cartSummary(shown)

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
          {state === 'ready' && count > 0 ? countLabel(count) : null}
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
        {state === 'error' ? (
          <EmptyState
            icon="alert"
            title="Não foi possível carregar o seu carrinho."
            action={
              // Recarregar é o único jeito de buscar de novo o carrinho do convidado.
              <Button variant="primary" size="md" onClick={() => location.reload()}>
                Tentar de novo
              </Button>
            }
          />
        ) : null}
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
            <CartSummary subtotalCents={subtotalCents} canCheckout={canCheckout} />
          </div>
        ) : null}
      </div>
    </>
  )
}
