import * as React from 'react'

import { CMSLink, linkHref } from '@/components/Link'
import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Icon } from '@/components/ui/icon'
import { type AppEnv, isVisible } from '@/lib/example'
import type { Header } from '@/payload-types'
import { cn } from '@/utilities/cn'

type MegaMenuEntry = NonNullable<Header['megaMenus']>[number]
type Column = NonNullable<MegaMenuEntry['columns']>[number]

/** O que um submenu mostra: colunas com link, o destaque e se é exemplo. */
export type Submenu = {
  columns: Column[]
  feature: MegaMenuEntry['feature']
  isExample: boolean
}

/**
 * Só os links com destino (`linkHref`: página despublicada ou URL vazia não
 * viram item vazio); coluna sem nenhum não aparece; sem coluna, não há submenu.
 */
function toSubmenu(
  entry: Pick<MegaMenuEntry, 'columns' | 'feature' | 'isExample'> | null | undefined,
  env: AppEnv,
): Submenu | null {
  if (!entry || !isVisible(entry.isExample, env)) return null
  const columns = (entry.columns ?? []).flatMap((column) => {
    const links = (column.links ?? []).filter(({ link }) => linkHref(link) !== null)
    return links.length > 0 ? [{ ...column, links }] : []
  })
  if (columns.length === 0) return null
  return { columns, feature: entry.feature, isExample: entry.isExample === true }
}

/** Submenu de uma categoria: o primeiro visível que aponta para ela. */
export function submenuOf(
  categoryId: number,
  megaMenus: Header['megaMenus'],
  env: AppEnv,
): Submenu | null {
  for (const entry of megaMenus ?? []) {
    // categoria apagada (null): não é de ninguém
    const id = typeof entry.category === 'object' ? entry.category?.id : entry.category
    if (id !== categoryId) continue
    const submenu = toSubmenu(entry, env)
    if (submenu) return submenu
  }
  return null
}

/** "Institucional": some sem coluna visível (ou em produção, se for exemplo). */
export function institutionalOf(
  institutional: Header['institutional'],
  env: AppEnv,
): (Submenu & { label: string }) | null {
  const submenu = toSubmenu(institutional, env)
  return submenu ? { ...submenu, label: institutional?.label || 'Institucional' } : null
}

/** Lista grande (12 linhas de Orixá) vai em 2 colunas (`ul.duo` de home.html). */
const DUO_FROM = 7

/**
 * Colunas de um submenu: o título da coluna rotula a lista (`aria-labelledby`)
 * e não é título de seção (o protótipo usava `h3` antes do `h1` da página).
 * `linkClassName` muda o visual do link (painel do computador × gaveta).
 */
export function SubmenuColumn({
  id,
  column,
  className,
  titleClassName,
  linkClassName,
  duo = false,
}: {
  id: string
  column: Column
  className?: string
  titleClassName?: string
  linkClassName: string
  duo?: boolean
}) {
  const links = column.links ?? []
  return (
    <div className={className}>
      <p id={id} className={titleClassName}>
        {column.title}
      </p>
      <ul
        aria-labelledby={id}
        className={cn(duo && links.length >= DUO_FROM && 'columns-2 gap-x-7')}
      >
        {links.map(({ link, id: linkId }, index) => (
          <li key={linkId ?? index} className="break-inside-avoid">
            <CMSLink {...link} className={linkClassName} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Painel do submenu (`.mega` de home.html): duas colunas e o destaque escuro.
 * Fica sempre no HTML (links rastreáveis) e some com `hidden` quando fechado;
 * ao abrir, entra com fade curto (parado com movimento reduzido).
 */
export function MegaMenu({
  id,
  label,
  submenu,
  open,
  onNavigate,
}: {
  id: string
  label: string
  submenu: Submenu
  open: boolean
  onNavigate: () => void
}) {
  const { columns, feature, isExample } = submenu
  return (
    <div
      id={id}
      role="group"
      aria-label={`Subcategorias de ${label}`}
      hidden={!open}
      // Link escolhido: o painel fecha (a página nova não abre com ele por cima).
      onClick={(event) => {
        if ((event.target as Element).closest('a')) onNavigate()
      }}
      className={cn(
        'foco-claro absolute inset-x-0 top-full z-menu grid animate-in overflow-hidden rounded-b-cartao border border-borda-padrao bg-superficie-cartao text-texto-primario shadow-sobreposto duration-(--duracao-media) fade-in-0 slide-in-from-top-1.5',
        // sem destaque, as colunas dividem a largura (nada de faixa vazia)
        feature?.text ? 'grid-cols-[1fr_1fr_17.5rem]' : 'grid-cols-2',
      )}
    >
      {columns.map((column, index) => (
        <SubmenuColumn
          key={column.id ?? index}
          id={`${id}-coluna-${index}`}
          column={column}
          duo
          className={cn('px-6 py-5.5', index > 0 && 'border-l border-borda-padrao')}
          titleClassName="mb-3 font-display text-base font-semiforte text-texto-primario"
          linkClassName="flex min-h-11 items-center text-sm text-texto-secundario no-underline transicao-suave hover:translate-x-1.5 hover:text-texto-primario"
        />
      ))}
      {feature?.text ? (
        <div className="superficie-escura relative col-start-3 flex min-h-57.5 flex-col justify-end bg-superficie-inversa p-5.5 text-texto-inverso">
          <Icon
            name="heptagram"
            size="lg"
            className="absolute top-4.5 right-4.5 text-destaque-marca opacity-35"
          />
          {feature.kicker ? (
            <p className="mb-1.5 text-mini font-semiforte tracking-sobretitulo text-destaque-texto-inverso uppercase">
              {feature.kicker}
            </p>
          ) : null}
          <p className="mb-3 font-display text-base leading-compacta">{feature.text}</p>
          {feature.link ? (
            <CMSLink
              {...feature.link}
              // Ilha escura dentro do painel claro (`foco-claro`): o anel volta ao inverso.
              className="self-start text-sm font-semiforte text-destaque-texto-inverso no-underline hover:underline focus-visible:outline-foco-inverso"
            />
          ) : null}
        </div>
      ) : null}
      <ExampleSeal
        show={isExample}
        className="pointer-events-none top-1 right-auto left-1 px-1.5 py-0 leading-compacta"
      />
    </div>
  )
}
