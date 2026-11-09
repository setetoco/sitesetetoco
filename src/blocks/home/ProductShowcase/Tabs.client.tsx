'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import Link from 'next/link'
import { useId, useState } from 'react'

import { type ExampleCard, ExampleProductCard } from '@/blocks/home/ExampleProductCard'
import { ProductCard } from '@/components/store/ProductCard'
import { Icon } from '@/components/ui/icon'
import { toast } from '@/components/ui/sonner'
import type { ShowcaseProduct } from '@/lib/showcase'
import { cn } from '@/utilities/cn'

/** Cartões da vitrine: produtos reais ou os do exemplo do protótipo (nunca os dois). */
export type ShowcaseCards =
  { kind: 'real'; products: ShowcaseProduct[] } | { kind: 'example'; cards: ExampleCard[] }

/** O protótipo mostra "Todos" + 4 categorias (as dos primeiros cards). */
const MAX_TABS = 4
const ALL = 'Todos'

type Item = { key: string; category?: string | null; node: React.ReactNode }

function RealCard({ product }: { product: ShowcaseProduct }) {
  const { addItem } = useCart()
  const availability = !product.inStock
    ? 'soldOut'
    : product.hasVariants
      ? 'hasOptions'
      : 'available'
  return (
    <ProductCard
      name={product.title}
      href={`/products/${product.slug}`}
      cents={product.cents}
      priceFrom={product.hasVariants}
      category={product.category}
      image={product.image}
      availability={availability}
      onAddToCart={async () => {
        await addItem({ product: product.id })
        toast.success('Item adicionado ao carrinho.')
      }}
    />
  )
}

function itemsOf(cards: ShowcaseCards): Item[] {
  return cards.kind === 'real'
    ? cards.products.map((product) => ({
        key: String(product.id),
        category: product.category,
        node: <RealCard product={product} />,
      }))
    : cards.cards.map((card, index) => ({
        key: card.id ?? String(index),
        category: card.category,
        node: <ExampleProductCard card={card} />,
      }))
}

/**
 * Cabeçalho (título, abas, "Ver todos") e grade da vitrine (`.bs-head` e
 * `.bs-grid` de home.html). As abas filtram por categoria: escolha única, então
 * é grupo de rádio (docs/design.md, Componentes 6), com o visual de pill do
 * protótipo e o check na escolhida (estado não só pela cor).
 */
export function ShowcaseGrid({
  title,
  headingId,
  tabs,
  viewAllLabel,
  cards,
}: {
  title: string
  headingId: string
  tabs: boolean
  viewAllLabel?: string | null
  cards: ShowcaseCards
}) {
  const name = useId()
  const [selected, setSelected] = useState(ALL)
  const items = itemsOf(cards)
  const categories = [
    ...new Set(items.flatMap((item) => (item.category ? [item.category] : []))),
  ].slice(0, MAX_TABS)
  const showTabs = tabs && categories.length > 1
  const shown =
    showTabs && selected !== ALL ? items.filter((item) => item.category === selected) : items

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3 lg:flex-nowrap lg:gap-6">
        <h2
          id={headingId}
          className="w-full font-display text-lg font-semiforte text-texto-primario lg:w-auto lg:text-xl"
        >
          {title}
        </h2>
        {showTabs ? (
          <fieldset className="flex flex-1 flex-wrap gap-2">
            <legend className="sr-only">Filtrar por categoria</legend>
            {[ALL, ...categories].map((category) => {
              const checked = selected === category
              return (
                <label
                  key={category}
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-pill px-4 text-sm font-medio transicao-suave',
                    // o rádio fica invisível: o anel de foco vai para a pill
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foco',
                    checked
                      ? 'bg-acao-primaria text-texto-sobre-acao'
                      : 'bg-superficie-elevada text-texto-primario hover:bg-superficie-cartao',
                  )}
                >
                  <input
                    type="radio"
                    name={name}
                    value={category}
                    checked={checked}
                    onChange={() => setSelected(category)}
                    className="sr-only"
                  />
                  {checked ? <Icon name="check" /> : null}
                  {category}
                </label>
              )
            })}
          </fieldset>
        ) : null}
        {viewAllLabel ? (
          <Link
            href="/shop"
            className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-sm font-semiforte whitespace-nowrap text-texto-secundario transicao-suave hover:text-destaque-texto"
          >
            {viewAllLabel}
            <Icon name="arrowRight" />
          </Link>
        ) : null}
      </div>
      {/* 2 colunas no celular (vão 12 px), 4 a partir de lg (vão 20 px), como o protótipo */}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        {shown.map((item) => (
          <li key={item.key}>{item.node}</li>
        ))}
      </ul>
    </>
  )
}
