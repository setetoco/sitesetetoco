import Link from 'next/link'
import { notFound } from 'next/navigation'
import React from 'react'

import { EmptyState } from '@/components/store/EmptyState'
import { SectionTitle } from '@/components/store/SectionTitle'
import { Button } from '@/components/ui/button'
import { activeFilterCount, type CatalogQuery, catalogHref } from '@/lib/catalog/params'
import { runCatalogQuery } from '@/lib/catalog/query'
import type { PriceRange } from '@/lib/catalog/settings'
import type { CatalogData, CatalogFilterItem } from '@/lib/catalog/types'
import { envOf, isExampleOnlyVisible } from '@/lib/example'

import { Breadcrumb, type Crumb } from './Breadcrumb'
import { CatalogGrid, NoResults } from './CatalogGrid'
import { CatalogNavigation } from './CatalogNavigation.client'
import { FiltersDrawer } from './FiltersDrawer.client'
import { FiltersEnhancer } from './FiltersEnhancer.client'
import { Pagination } from './Pagination'
import { ResultsBar } from './ResultsBar'
import { RESULTS_ID, RESULTS_TITLE_ID } from './resultsTitle'

/** Largura e respiro da página (`main` de categoria.html: 24 px no topo, 20 px nos lados). */
const CATALOG_PAGE_CLASS = 'mx-auto w-full max-w-loja px-5 pt-6 pb-14'
/** Coluna de filtros (250 px, `.plp`) + resultados a partir de `lg`; abaixo, a coluna some. */
const CATALOG_COLUMNS_CLASS = 'grid items-start gap-7 lg:grid-cols-[15.625rem_minmax(0,1fr)]'

type Props = {
  title: string
  /** Frase embaixo do `h1`; sem ela, nenhum parágrafo. */
  description?: string
  /** Caminho da página (`/categoria/velas`), base dos links. */
  path: string
  data: CatalogData
  settings: { ranges: PriceRange[] }
  query: CatalogQuery
  /** Página da categoria: só os produtos dela, sem o grupo Categoria. */
  base?: { categoria: string }
  /**
   * Busca (`/shop?q=`): só os produtos achados (id → nota) e o `h1` vira
   * "N resultados para 'q'"; nada achado e sem filtro tem o vazio próprio.
   */
  search?: { q: string; relevance: Map<number, number> }
  breadcrumb: Crumb[]
  /**
   * Decidido na página (servidor): em produção, nenhum item de exemplo do
   * protótipo (ordens por avaliação, "Últimas unidades", "Sob encomenda", coração).
   */
  isProduction: boolean
}

/** `h1` da busca: "1 resultado para 'vela'", "3 resultados para 'vela'". */
const resultsFor = (total: number, q: string) =>
  `${total} ${total === 1 ? 'resultado' : 'resultados'} para '${q}'`

/** A lista enxuta da gaveta (R1): o que filtro e contagem usam, sem foto nem nome. */
const slim = ({ id, cents, inStock, createdAt, terms }: CatalogFilterItem): CatalogFilterItem => ({
  id,
  cents,
  inStock,
  createdAt,
  terms,
})

/**
 * Página de catálogo (categoria.html), comum à categoria e à `/shop`: caminho,
 * `h1` e frase, coluna de filtros (a partir de `lg`), barra de resultados,
 * grade e paginação. Página além da última → 404. A coluna não fica presa
 * (`sticky`, docs/design.md, Layout 3). A barra de resultados (e a região viva
 * da contagem) fica no mesmo lugar com ou sem resultado: o leitor anuncia a
 * contagem nova a cada filtro.
 */
export function CatalogPage({
  title,
  description,
  path,
  data,
  settings,
  query,
  base,
  search,
  breadcrumb,
  isProduction,
}: Props) {
  const showExamples = isExampleOnlyVisible(envOf(isProduction))
  const relevance = search?.relevance
  const result = runCatalogQuery(data, query, { ranges: settings.ranges, base, relevance })
  if (result.outOfRange) notFound()
  const store = base
    ? data.items.filter((item) => item.terms.categoria.includes(base.categoria))
    : data.items
  // A base dos filtros e da gaveta: com busca, só os achados.
  const pool = relevance ? store.filter((item) => relevance.has(item.id)) : store

  return (
    <div className={CATALOG_PAGE_CLASS}>
      <Breadcrumb items={breadcrumb} />
      <header className="mb-5.5">
        {/* O termo da busca vem do cliente: palavra longa quebra (sem rolagem lateral em 320 px).
            text-balance/text-pretty: a última linha não fica com uma palavra só (nada é cortado). */}
        <SectionTitle as="h1" className="wrap-anywhere text-balance">
          {search ? resultsFor(result.total, search.q) : title}
        </SectionTitle>
        {description ? (
          <p className="mt-1 text-sm text-pretty text-texto-secundario">{description}</p>
        ) : null}
      </header>

      {store.length === 0 ? (
        <EmptyCatalog inCategory={base !== undefined} />
      ) : search && pool.length === 0 && activeFilterCount(query) === 0 ? (
        // "Limpar todos os filtros" voltaria para o mesmo endereço.
        <NothingFound q={search.q} />
      ) : (
        <CatalogNavigation current={catalogHref(path, query)}>
          <div className={CATALOG_COLUMNS_CLASS}>
            {/* Os filtros não usam a lista de produtos: sem ela, o payload do cliente fica menor. */}
            <FiltersEnhancer
              result={{ ...result, items: [] }}
              query={query}
              path={path}
              showExamples={showExamples}
            />
            {/* Alvo do foco ao trocar de página (`focusResults`, que põe o `tabindex` na hora e tira
                no blur: fixo, o clique do mouse no vão da lista acenderia o anel), com o anel do
                token `foco` em `focus:` (foco por script não acende `:focus-visible` em todo navegador).
                O `scroll-padding` do html já tira o cabeçalho preso; a margem dá respiro. */}
            <section
              id={RESULTS_ID}
              aria-labelledby={RESULTS_TITLE_ID}
              className="relative min-w-0 scroll-mt-4 focus:outline-2 focus:outline-offset-2 focus:outline-foco"
            >
              {/* Só dá o nome à seção: o protótipo não tem título visível aqui. */}
              <h2 id={RESULTS_TITLE_ID} className="sr-only">
                Lista de produtos
              </h2>
              <ResultsBar
                result={result}
                query={query}
                path={path}
                showExamples={showExamples}
                filterButton={
                  <FiltersDrawer
                    query={query}
                    path={path}
                    items={pool.map(slim)}
                    lists={data.lists}
                    ranges={settings.ranges}
                    base={base}
                    showExamples={showExamples}
                  />
                }
              />
              {result.total === 0 ? (
                <NoResults query={query} path={path} />
              ) : (
                <CatalogGrid items={result.items} showExamples={showExamples} />
              )}
              <Pagination
                page={result.page}
                pageCount={result.pageCount}
                hrefFor={(n) => catalogHref(path, query, { pagina: n })}
              />
            </section>
          </div>
        </CatalogNavigation>
      )}
    </div>
  )
}

/** Nenhum produto publicado na base: nunca beco sem saída. */
function EmptyCatalog({ inCategory }: { inCategory: boolean }) {
  return inCategory ? (
    <EmptyState
      title="Ainda não há produtos nesta categoria"
      action={
        <Button asChild variant="primary" size="md">
          <Link href="/shop">Ver todos os produtos</Link>
        </Button>
      }
    >
      Enquanto isso, veja os outros produtos da loja.
    </EmptyState>
  ) : (
    <EmptyState
      title="Ainda não há produtos à venda"
      action={
        <Button asChild variant="primary" size="md">
          <Link href="/">Voltar para a página inicial</Link>
        </Button>
      }
    />
  )
}

/** Busca sem nenhum achado (a 7B acrescenta as categorias e o "Você quis dizer"). */
function NothingFound({ q }: { q: string }) {
  return (
    <EmptyState
      className="wrap-anywhere"
      title={`Nada encontrado para '${q}'`}
      action={
        <Button asChild variant="primary" size="md">
          <Link href="/shop">Ver todos os produtos</Link>
        </Button>
      }
    >
      Tente outra palavra ou veja todos os produtos da loja.
    </EmptyState>
  )
}

/**
 * Falha ao ler o catálogo: cabeçalho e rodapé ficam de pé e "Tentar de novo"
 * recarrega o mesmo endereço (link comum: busca tudo de novo, até sem JavaScript).
 */
export function CatalogLoadError({ retryHref }: { retryHref: string }) {
  return (
    <div className="container py-secao">
      <EmptyState
        as="h1"
        icon="alert"
        title="Não foi possível carregar os produtos"
        action={
          <Button asChild variant="primary" size="md">
            <a href={retryHref}>Tentar de novo</a>
          </Button>
        }
      >
        Tente de novo em alguns instantes.
      </EmptyState>
    </div>
  )
}
