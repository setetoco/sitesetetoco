'use client'

import { useRouter } from 'next/navigation'
import React, { useEffect, useRef, useState, useTransition } from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { activeFilterCount, type CatalogQuery, catalogHref } from '@/lib/catalog/params'
import { runCatalogQuery } from '@/lib/catalog/query'
import type { PriceRange } from '@/lib/catalog/settings'
import type { CatalogData, CatalogFilterItem } from '@/lib/catalog/types'

import { CatalogFilters } from './CatalogFilters.client'
import { useRequested } from './CatalogNavigation.client'
import { products } from './FilterGroup'
import { focusLost, focusResults } from './resultsTitle'

type Props = {
  /** Filtros aplicados (o endereço). */
  query: CatalogQuery
  /** Caminho da página (`/categoria/velas`). */
  path: string
  /** Produtos da base (categoria ou resultado da busca), só com o que filtro e contagem usam. */
  items: CatalogFilterItem[]
  lists: CatalogData['lists']
  ranges: PriceRange[]
  /** Página da categoria: esconde o grupo Categoria (como no servidor). */
  base?: { categoria: string }
  /** Itens de exemplo nos filtros (só no desenvolvimento). */
  showExamples?: boolean
}

/**
 * Filtros do celular (`.f-open` e a gaveta `.plp-filters.open` de
 * categoria.html; o botão some a partir de `lg`, pelo CSS). A gaveta guarda um
 * rascunho: contagens e "Ver N produtos" saem de `runCatalogQuery` no próprio
 * navegador, sobre a lista enxuta. Só "Ver N produtos" aplica (um push) e leva
 * o foco à seção dos resultados quando a navegação chega, salvo se o cliente já
 * levou o foco a outro controle nesse meio tempo (o "Ordenar por"); Esc e
 * "Fechar filtros" descartam e o foco volta ao botão. O rascunho abre do último
 * pedido ainda a caminho (`requested`, de qualquer controle) ou do endereço, e
 * "Ver N produtos" registra o seu: uma ordem escolhida antes da resposta leva o
 * filtro recém-aplicado, e um filtro aplicado antes da resposta leva a ordem.
 */
export function FiltersDrawer({ query, path, items, lists, ranges, base, showExamples }: Props) {
  const router = useRouter()
  const { requested, request } = useRequested()
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState(query)
  const [isPending, startTransition] = useTransition()
  /** Aplicou: o foco vai aos resultados, não volta ao botão. */
  const applied = useRef(false)
  /** Falta levar o foco aos resultados quando a navegação chegar (fim da transição). */
  const focusAfterNav = useRef(false)
  /** A gaveta (fica montada durante a animação de saída, com o foco ainda dentro). */
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isPending) return
    if (focusAfterNav.current && !isOpen) {
      focusAfterNav.current = false
      // O foco já foi para outro lugar (o "Ordenar por", por exemplo): fica lá.
      if (focusLost() || content.current?.contains(document.activeElement)) focusResults()
    }
  }, [isPending, isOpen])

  /** De onde o rascunho parte: o pedido a caminho ou o endereço. */
  const from = requested ?? query
  // Rota mudou por fora com a gaveta aberta (voltar/avançar): fecha e o
  // rascunho cai (reabrir parte do endereço novo). Padrão do React para reagir
  // a prop no render. A chegada da própria base da gaveta (abriu sobre a ordem
  // a caminho e ela chegou) não é "por fora": a gaveta e o rascunho ficam.
  const current = catalogHref(path, query)
  const [seen, setSeen] = useState(current)
  const [openedOn, setOpenedOn] = useState(current)
  if (seen !== current) {
    setSeen(current)
    if (current !== openedOn) setIsOpen(false)
  }

  const active = activeFilterCount(query)
  const result = runCatalogQuery({ items, lists }, draft, { ranges, base })

  const apply = () => {
    // Fora a página (mudar filtro volta à 1ª): sem mudança, só fecha.
    const next = { ...draft, pagina: 1 }
    const href = catalogHref(path, next)
    if (href !== catalogHref(path, from, { pagina: 1 })) {
      applied.current = true
      focusAfterNav.current = true
      request(next)
      startTransition(() => router.push(href, { scroll: false }))
    }
    setIsOpen(false)
  }

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (open) {
          setDraft(from)
          setOpenedOn(catalogHref(path, from))
          applied.current = false
        }
        setIsOpen(open)
      }}
    >
      <SheetTrigger asChild>
        <Button
          variant="secondary"
          size="md"
          aria-label={
            active > 0
              ? `Filtrar, ${active} ${active === 1 ? 'filtro ativo' : 'filtros ativos'}`
              : undefined
          }
          className="gap-2 rounded-pill px-4 text-sm lg:hidden"
        >
          <Icon name="filter" />
          Filtrar
          {active > 0 ? (
            <span
              aria-hidden="true"
              className="grid h-4.5 min-w-4.5 place-items-center rounded-pill bg-acao-primaria px-1 text-xs text-texto-sobre-acao tnum"
            >
              {active}
            </span>
          ) : null}
        </Button>
      </SheetTrigger>

      <SheetContent
        ref={content}
        side="right"
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (applied.current) event.preventDefault()
        }}
        className="w-[min(86vw,21.25rem)] gap-0 border-0 bg-superficie-cartao text-texto-primario sm:max-w-none"
      >
        <div className="superficie-escura flex items-center justify-between bg-superficie-inversa-elevada py-2 pr-2 pl-5 text-texto-inverso">
          {/* `SheetTitle` nasce com `text-foreground` (escuro), que ganharia da cor da faixa. */}
          <SheetTitle className="font-display text-base font-semiforte text-texto-inverso">
            Filtrar
          </SheetTitle>
          <SheetClose asChild>
            <Button
              variant="link"
              size="clear"
              aria-label="Fechar filtros"
              className="size-11 text-texto-inverso no-underline hover:bg-superficie-inversa-realce hover:text-texto-inverso"
            >
              <Icon name="close" size="md" />
            </Button>
          </SheetClose>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
          <CatalogFilters
            result={result}
            query={draft}
            onChange={setDraft}
            showExamples={showExamples}
          />
        </div>
        <div className="border-t border-borda-padrao p-3">
          {/* A contagem da barra de resultados fica atrás do modal (inerte): a gaveta anuncia
              a dela. Nasce com a gaveta: só a mudança é anunciada ("marcado, 8 produtos"). */}
          <p role="status" className="sr-only">
            {products(result.total)}
          </p>
          <Button variant="primary" size="md" onClick={apply} className="w-full rounded-pill">
            Ver {products(result.total)}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
