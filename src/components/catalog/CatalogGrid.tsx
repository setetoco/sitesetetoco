import Link from 'next/link'
import React from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { type CatalogQuery, catalogHref, NO_FILTERS } from '@/lib/catalog/params'
import type { CatalogItem } from '@/lib/catalog/types'

import { CatalogCard } from './CatalogCard'

/** 1ª linha da grade no computador (3 colunas): a foto do LCP está nela. */
const PRELOADED = 3

/** Classes da grade: a página e o esqueleto de carregamento usam a mesma (nada pula). */
export const CATALOG_GRID_CLASS = 'grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-5'

/**
 * Grade de resultados (`.plp-grid` de categoria.html): 2 colunas no celular
 * (vão 12 px) e 3 a partir de `md` (vão 20 px a partir de `lg`), como o
 * protótipo. Com a coluna de filtros ao lado (a partir de `lg`), 4 colunas
 * deixariam o card com ~160 px e o botão "Adicionar ao carrinho" sem espaço.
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
    <ul className={CATALOG_GRID_CLASS}>
      {items.map((item, index) => (
        <li key={item.id}>
          <CatalogCard
            product={{ ...item, category: item.categoryTitle }}
            preload={index < PRELOADED}
            imageUsage="catalogCard"
            showExamples={showExamples}
          />
        </li>
      ))}
    </ul>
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
