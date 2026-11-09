import React from 'react'

import { CATALOG_GRID_CLASS } from '@/components/catalog/CatalogGrid'
import { CATALOG_COLUMNS_CLASS, CATALOG_PAGE_CLASS } from '@/components/catalog/CatalogPage'
import { ProductGridSkeleton } from '@/components/store/Skeleton'

/**
 * Categoria carregando: as caixas da página (caminho, título e frase, coluna de
 * filtros, barra de resultados e a grade de 3 colunas) no tamanho final, para
 * nada pular quando ela chega. Só a grade anuncia "Carregando produtos…".
 */
export default function Loading() {
  return (
    <div className={CATALOG_PAGE_CLASS}>
      <div aria-hidden>
        <div className="mt-1 mb-4.5 flex h-[1lh] items-center text-sm">
          <span className="esqueleto h-3 w-28 rounded-miudo" />
        </div>
        <div className="mb-5.5">
          <div className="flex h-[1lh] items-center font-display text-2xl leading-titulo md:text-3xl">
            <span className="esqueleto h-6 w-40 rounded-miudo md:h-7" />
          </div>
          {/* Linha da frase da categoria; some quando ela não tem frase. */}
          <div className="mt-1 flex h-[1lh] items-center text-sm">
            <span className="esqueleto h-3 w-56 rounded-miudo" />
          </div>
        </div>
      </div>
      <div className={CATALOG_COLUMNS_CLASS}>
        <div
          aria-hidden
          className="hidden flex-col gap-4 rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 lg:flex"
        >
          <span className="esqueleto h-3 w-16 rounded-miudo" />
          <span className="esqueleto h-4 w-full rounded-miudo" />
          <span className="esqueleto h-4 w-3/4 rounded-miudo" />
          <span className="esqueleto h-4 w-5/6 rounded-miudo" />
        </div>
        <div className="min-w-0">
          <div aria-hidden className="mb-3 flex h-11 items-center">
            <span className="esqueleto h-3 w-24 rounded-miudo" />
          </div>
          <ProductGridSkeleton
            count={12}
            label="Carregando produtos…"
            gridClassName={CATALOG_GRID_CLASS}
          />
        </div>
      </div>
    </div>
  )
}
