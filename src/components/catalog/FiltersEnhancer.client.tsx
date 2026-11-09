'use client'

import { useRouter } from 'next/navigation'
import React, { startTransition, useEffect, useRef, useState } from 'react'

import { type CatalogQuery, catalogHref } from '@/lib/catalog/params'
import type { CatalogResult } from '@/lib/catalog/query'
import type { CatalogFilterItem } from '@/lib/catalog/types'

import { CatalogFilters } from './CatalogFilters.client'
import { focusResultsTitle } from './resultsTitle'

type Props = {
  result: CatalogResult<CatalogFilterItem>
  query: CatalogQuery
  /** Caminho da página (`/categoria/velas`). */
  path: string
}

/** Espera depois da última mudança: setas no Preço e cliques seguidos viram uma navegação só. */
const DEBOUNCE_MS = 250

/**
 * Coluna de filtros do computador (`.plp-filters` de categoria.html; só a
 * partir de `lg`, pelo CSS). Mudar aplica sozinho: a caixa marca na hora e,
 * 250 ms depois da última mudança, um `router.push` com a escolha toda, sem
 * rolar (o foco fica no controle). O endereço volta a mandar quando a
 * navegação chega. Trocar só de página rola até os resultados e foca o título.
 */
export function FiltersEnhancer({ result, query, path }: Props) {
  const router = useRouter()
  const current = catalogHref(path, query)

  // Escolha local até a navegação chegar (padrão do React para reagir a prop no render).
  const [draft, setDraft] = useState(query)
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setDraft(query)
  }

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const onChange = (next: CatalogQuery) => {
    setDraft(next)
    clearTimeout(timer.current)
    const href = catalogHref(path, next)
    timer.current = setTimeout(() => {
      if (href !== current) startTransition(() => router.push(href, { scroll: false }))
    }, DEBOUNCE_MS)
  }

  // Só a página mudou (paginação, voltar): leva o leitor ao começo da lista nova.
  const filters = catalogHref(path, query, { pagina: 1 })
  const last = useRef({ filters, pagina: query.pagina })
  useEffect(() => {
    const before = last.current
    last.current = { filters, pagina: query.pagina }
    if (before.filters === filters && before.pagina !== query.pagina) focusResultsTitle()
  }, [filters, query.pagina])

  return (
    <aside
      aria-label="Filtros de produtos"
      className="hidden rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 lg:block"
    >
      <CatalogFilters result={result} query={draft} path={path} onChange={onChange} />
    </aside>
  )
}
