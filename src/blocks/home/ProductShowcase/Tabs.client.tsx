'use client'

import Link from 'next/link'
import { useId, useState } from 'react'

import { type ExampleCard, ExampleProductCard } from '@/blocks/home/ExampleProductCard'
import { CartAddProvider } from '@/components/Cart/CartAddProvider'
import { CatalogCard } from '@/components/catalog/CatalogCard'
import { Icon } from '@/components/ui/icon'
import type { ShowcaseProduct } from '@/lib/showcase'
import { cn } from '@/utilities/cn'

/** Cartões da vitrine: produtos reais ou os do exemplo do protótipo (nunca os dois). */
export type ShowcaseCards =
  { kind: 'real'; products: ShowcaseProduct[] } | { kind: 'example'; cards: ExampleCard[] }

/** O protótipo mostra "Todos" + 4 categorias (as dos primeiros cards). */
const MAX_TABS = 4
const ALL = 'Todos'

type Item = { key: string; category?: string | null; node: React.ReactNode }

function itemsOf(cards: ShowcaseCards): Item[] {
  return cards.kind === 'real'
    ? cards.products.map((product) => ({
        key: String(product.id),
        category: product.category,
        node: <CatalogCard product={product} />,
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
 * é grupo de rádio (docs/04-frontend/componentes.md, Componentes 6), com o visual de pill do
 * protótipo e o check na escolhida (estado não só pela cor). Com produtos
 * reais, as ações do carrinho são uma só para a vitrine (`CartAddProvider` em
 * volta da grade: o card que a aba esconde sai, a grade fica e vê o resultado).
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
  // 2 colunas no celular (vão 12 px), 4 a partir de lg (vão 20 px), como o protótipo
  const grid = (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
      {shown.map((item) => (
        <li key={item.key}>{item.node}</li>
      ))}
    </ul>
  )

  return (
    <>
      {/* Em toda tela: título e "Ver todos" na 1ª linha e as abas abaixo, quebrando só
          entre elas. A ordem do documento é a da tela (título, "Ver todos", abas): o Tab
          e o leitor de tela seguem o que se vê (decisão do dono, 09/12/2026; antes, no
          celular, o "Ver todos" vinha antes das abas na tela e depois delas no Tab). Sem
          rolagem lateral: a aba cortada pela borda teria menos de 44 px de alvo. */}
      <div className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 lg:gap-x-6">
        <h2
          id={headingId}
          className="col-start-1 row-start-1 font-display text-lg font-semiforte text-texto-primario lg:text-xl"
        >
          {title}
        </h2>
        {viewAllLabel ? (
          <Link
            href="/shop"
            className="col-start-2 row-start-1 inline-flex min-h-11 items-center gap-1.5 justify-self-end text-sm font-semiforte whitespace-nowrap text-texto-secundario transicao-suave hover:text-destaque-texto"
          >
            {viewAllLabel}
            <Icon name="arrowRight" />
          </Link>
        ) : null}
        {showTabs ? (
          <fieldset className="col-span-2 row-start-2 flex min-w-0 flex-wrap gap-2">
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
      </div>
      {cards.kind === 'real' ? <CartAddProvider>{grid}</CartAddProvider> : grid}
    </>
  )
}
