import Link from 'next/link'
import React from 'react'

import { Icon } from '@/components/ui/icon'
import { type CatalogQuery, catalogHref, NO_FILTERS } from '@/lib/catalog/params'
import type { CatalogResult } from '@/lib/catalog/query'

import { products } from './FilterGroup'
import { SortSelect } from './SortSelect.client'

type Props = {
  result: CatalogResult
  query: CatalogQuery
  /** Caminho da página (`/categoria/velas`), base dos links. */
  path: string
  /** Botão "Filtrar" do celular (`FiltersDrawer`), antes da contagem (`.f-open`). */
  filterButton?: React.ReactNode
  /** Ordens de exemplo (só no desenvolvimento); em produção nem são renderizadas. */
  showExamples?: boolean
}

/** `key`: estável entre consultas (o `href` muda quando outro filtro sai e remontaria o chip). */
type ActiveFilter = { key: string; title: string; href: string }

/**
 * Filtros ativos, na ordem da coluna (grupos, Preço, Disponibilidade). Os
 * nomes vêm do resultado: opção e faixa marcadas sempre estão nele. Remover
 * tira só aquele valor; a lista de cada grupo já está na ordem do cadastro.
 */
function activeFilters({ result, query, path }: Props): ActiveFilter[] {
  const active: ActiveFilter[] = []
  for (const group of result.groups) {
    for (const option of group.options) {
      if (!query[group.key].includes(option.slug)) continue
      active.push({
        key: `${group.key}:${option.slug}`,
        title: option.title,
        href: catalogHref(path, query, {
          [group.key]: query[group.key].filter((slug) => slug !== option.slug),
        }),
      })
    }
  }
  const range = result.prices.find(({ id }) => id === query.preco)
  if (range) {
    active.push({
      key: 'preco',
      title: range.label,
      href: catalogHref(path, query, { preco: null }),
    })
  }
  if (query.emEstoque) {
    active.push({
      key: 'emEstoque',
      title: 'Em estoque',
      href: catalogHref(path, query, { emEstoque: false }),
    })
  }
  return active
}

/**
 * Topo dos resultados (`.plp-toolbar` e `.chips` de categoria.html): contagem,
 * "Ordenar por" e os chips dos filtros ativos. Chips e "Limpar tudo" são
 * links (funcionam sem JavaScript); "Limpar tudo" mantém a busca e a ordem,
 * como o "Limpar filtros" da coluna.
 */
export function ResultsBar(props: Props) {
  const { result, query, path, filterButton, showExamples } = props
  const active = activeFilters(props)

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {filterButton}
        {/* Região viva desde o 1º render: o leitor anuncia a contagem nova ao filtrar. */}
        <p role="status" className="flex-1 text-sm text-texto-secundario tnum">
          {result.total === 0 ? 'Nenhum produto encontrado' : products(result.total)}
        </p>
        <SortSelect query={query} path={path} showExamples={showExamples} />
      </div>

      {active.length > 0 ? (
        // Vão vertical de 12 px: a área de toque de 44 px de cada chip não invade a linha de baixo.
        // min-h-8 (não h-8): nome que quebra em 2 linhas cresce a pílula em vez de vazar dela.
        // role="list": o WebKit deixa de expor a lista sem marcador (list-style: none).
        <div className="mb-3.5 flex flex-wrap items-center gap-x-2 gap-y-3">
          <ul role="list" aria-label="Filtros ativos" className="flex flex-wrap gap-x-2 gap-y-3">
            {active.map(({ key, title, href }) => (
              <li key={key}>
                <Link
                  href={href}
                  aria-label={`Remover filtro ${title}`}
                  className="group relative flex min-h-8 items-center gap-1.5 rounded-pill bg-superficie-elevada py-1.5 pr-2 pl-3.5 text-xs text-texto-primario after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']"
                >
                  <span className="break-words">{title}</span>
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-pill text-texto-secundario transicao-suave group-hover:bg-superficie-cartao group-hover:text-feedback-erro-texto">
                    <Icon name="close" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={catalogHref(path, query, NO_FILTERS)}
            className="relative flex min-h-8 items-center px-2.5 text-xs font-semiforte text-texto-secundario transicao-suave after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] hover:text-feedback-erro-texto"
          >
            Limpar tudo
          </Link>
        </div>
      ) : null}
    </>
  )
}
