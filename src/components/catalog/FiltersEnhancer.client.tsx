'use client'

import { useRouter } from 'next/navigation'
import React, { startTransition, useEffect, useRef, useState } from 'react'

import { type CatalogQuery, catalogHref, type SortKey } from '@/lib/catalog/params'
import type { CatalogResult } from '@/lib/catalog/query'
import type { CatalogFilterItem } from '@/lib/catalog/types'

import { CatalogFilters } from './CatalogFilters.client'
import { useRegisterSorter, useRequested } from './CatalogNavigation.client'
import { focusLost, focusResults } from './resultsTitle'

type Props = {
  result: CatalogResult<CatalogFilterItem>
  query: CatalogQuery
  /** Caminho da página (`/categoria/velas`). */
  path: string
  /** Itens de exemplo nos filtros (só no desenvolvimento). */
  showExamples?: boolean
}

/** Espera depois da última mudança: setas no Preço e cliques seguidos viram uma navegação só. */
const DEBOUNCE_MS = 250

/**
 * Coluna de filtros do computador (`.plp-filters` de categoria.html; só a
 * partir de `lg`, pelo CSS). Mudar aplica sozinho: a caixa marca na hora e,
 * 250 ms depois da última mudança, um `router.push` com a escolha toda, sem
 * rolar (o foco fica no controle). O endereço volta a mandar quando a nossa
 * navegação chega; se ele mudar por fora antes disso (chip, voltar), a mudança
 * que esperava cai. O "Ordenar por" não é "por fora": ele navega por aqui
 * (`CatalogNavigation`), na hora, com a ordem nova mais a escolha pendente ou
 * o último pedido de qualquer controle (`requested`), e a espera cai sem
 * perder nada (senão o push da coluna, feito do endereço antigo, desfaria a
 * ordem). Todo push daqui também vira o `requested`. Trocar só de página rola até os resultados e foca
 * a seção deles; mudar filtro também, mas só quando a navegação veio de fora e
 * o foco se perdeu (o chip, o "Limpar tudo" ou o "Limpar todos os filtros"
 * ativado sumiu da página). A navegação da própria coluna nunca move o foco:
 * no Safari e no Firefox do Mac o clique não foca botão, então a caixa (um
 * `button`) deixa o foco no body e a regra pularia a página a cada clique.
 */
export function FiltersEnhancer({ result, query, path, showExamples }: Props) {
  const router = useRouter()
  const current = catalogHref(path, query)
  /** O endereço sem a página: mudar filtro sempre volta à 1ª. */
  const filters = catalogHref(path, query, { pagina: 1 })

  // Escolha local até a navegação chegar; `pending` é a consulta esperando os
  // 250 ms e `pushed` o endereço que a coluna já empurrou e ainda não chegou
  // (padrão do React para reagir a prop no render). Chegou qualquer endereço,
  // o `CatalogNavigation` já soltou o `requested`: o endereço manda.
  const [draft, setDraft] = useState(query)
  const [pending, setPending] = useState<CatalogQuery | null>(null)
  const [pushed, setPushed] = useState<string | null>(null)
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setPushed(null)
    if (current === pushed) {
      // A nossa navegação chegou: o endereço manda, salvo mudança feita depois do push.
      if (pending === null) setDraft(query)
    } else {
      // Mudou por fora: a espera cai e o endereço manda.
      setPending(null)
      setDraft(query)
    }
  }

  /** O último endereço que a coluna empurrou, para o efeito do foco reconhecer a chegada. */
  const own = useRef<string | null>(null)
  const { requested, request } = useRequested()
  useEffect(() => {
    if (pending === null) return
    const id = setTimeout(() => {
      const href = catalogHref(path, pending)
      setPending(null)
      setPushed(href)
      own.current = href
      request(pending)
      startTransition(() => router.push(href, { scroll: false }))
    }, DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [pending, path, request, router])

  const onChange = (next: CatalogQuery) => {
    setDraft(next)
    const href = catalogHref(path, next)
    // Igual ao que vale (ou ao que já foi empurrado), fora a página: nada a navegar.
    setPending(href === (pushed ?? filters) ? null : next)
  }

  // Ordem nova (do "Ordenar por"): sai na hora e volta à 1ª página. A base é a
  // escolha esperando os 250 ms (vai junto e a espera cai) ou, sem ela, o
  // último pedido de qualquer controle ainda a caminho (a gaveta, no celular;
  // esta coluna, escondida, só vê o endereço antigo) ou o endereço. Conta como
  // navegação da coluna: chegou, o endereço manda e o foco não se move.
  useRegisterSorter((ordem: SortKey) => {
    const next = { ...(pending ?? requested ?? query), ordem, pagina: 1 }
    const href = catalogHref(path, next)
    setDraft(next)
    setPending(null)
    setPushed(href)
    own.current = href
    request(next)
    startTransition(() => router.push(href, { scroll: false }))
  })

  // Só a página mudou (paginação, voltar): leva o leitor ao começo da lista nova.
  // Filtro mudou por fora e o foco caiu no body (o link ativado sumiu; o Next
  // não move o foco): idem. A navegação da própria coluna não move o foco nem
  // rola (`scroll: false`), esteja ele na caixa ou no body (ver acima).
  const last = useRef({ filters, pagina: query.pagina })
  useEffect(() => {
    const before = last.current
    last.current = { filters, pagina: query.pagina }
    // Qualquer chegada limpa a marca: um push que perdeu para uma mudança de fora não fica valendo.
    const fromColumn = own.current === current
    own.current = null
    if (before.filters === filters && before.pagina !== query.pagina) focusResults()
    else if (before.filters !== filters && !fromColumn && focusLost()) focusResults()
  }, [current, filters, query.pagina])

  return (
    <aside
      aria-label="Filtros de produtos"
      className="hidden rounded-cartao border border-borda-padrao bg-superficie-cartao p-5 lg:block"
    >
      <CatalogFilters
        result={result}
        query={draft}
        onChange={onChange}
        showExamples={showExamples}
      />
    </aside>
  )
}
