import Link from 'next/link'
import React from 'react'

import { CartAddProvider } from '@/components/Cart/CartAddProvider'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { type CatalogQuery, catalogHref, NO_FILTERS } from '@/lib/catalog/params'
import type { CatalogItem } from '@/lib/catalog/types'

import { type CardProduct, CatalogCard } from './CatalogCard'

/** 1ª linha da grade no computador (3 colunas): a foto do LCP está nela. */
const PRELOADED = 3

/** Classes da grade (`.plp-grid`); o catálogo não tem esqueleto (docs/04-frontend/layout.md, Layout 3). */
const CATALOG_GRID_CLASS = 'grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-5'

/** Só o que o card (cliente) usa: `terms` e `createdAt` não vão ao navegador. */
const cardProduct = ({
  id,
  slug,
  title,
  cents,
  hasVariants,
  inStock,
  categoryTitle,
  categoryIcon,
  line,
  image,
}: CatalogItem): CardProduct => ({
  id,
  slug,
  title,
  cents,
  hasVariants,
  inStock,
  ...(categoryTitle ? { category: categoryTitle } : {}),
  ...(categoryIcon ? { categoryIcon } : {}),
  ...(line ? { line } : {}),
  ...(image ? { image } : {}),
})

/**
 * Grade de resultados (`.plp-grid` de categoria.html): 2 colunas no celular
 * (vão 12 px) e 3 a partir de `md` (vão 20 px a partir de `lg`), como o
 * protótipo. Com a coluna de filtros ao lado (a partir de `lg`), 4 colunas
 * deixariam o card com ~160 px e o botão "Adicionar ao carrinho" sem espaço.
 * As ações do carrinho são uma só para a grade (`CartAddProvider`).
 */
export function CatalogGrid({
  items,
  showExamples,
}: {
  items: CatalogItem[]
  /** Coração de exemplo nos cards (só no desenvolvimento). */
  showExamples?: boolean
}) {
  return (
    <CartAddProvider>
      {/* role="list": o WebKit deixa de expor a lista sem marcador (list-style: none). */}
      <ul role="list" className={CATALOG_GRID_CLASS}>
        {items.map((item, index) => (
          <li key={item.id}>
            <CatalogCard
              product={cardProduct(item)}
              preload={index < PRELOADED}
              imageUsage="catalogCard"
              showExamples={showExamples}
            />
          </li>
        ))}
      </ul>
    </CartAddProvider>
  )
}

/** Filtros sem resultado (`.plp-empty`): nunca beco sem saída. A busca fica. */
export function NoResults({ query, path }: { query: CatalogQuery; path: string }) {
  return (
    <EmptyState
      title="Nenhum produto com esses filtros"
      action={
        <Button asChild variant="primary" size="md">
          <Link href={catalogHref(path, query, NO_FILTERS)}>Limpar todos os filtros</Link>
        </Button>
      }
    >
      Tente remover algum filtro para ver mais opções.
    </EmptyState>
  )
}
