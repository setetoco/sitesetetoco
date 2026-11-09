'use client'

import Link from 'next/link'
import React, { useId } from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { toast } from '@/components/ui/sonner'
import { type CatalogQuery, catalogHref, NO_FILTERS } from '@/lib/catalog/params'
import type { CatalogResult, FacetGroup } from '@/lib/catalog/query'
import type { CatalogFilterItem } from '@/lib/catalog/types'
import { EXAMPLE_ITEM_TOAST } from '@/lib/example'
import { cn } from '@/utilities/cn'

import { FilterGroup, OptionText } from './FilterGroup'

type Props = {
  /** Só grupos, faixas e estoque: vale o do servidor ou o da gaveta (lista enxuta). */
  result: CatalogResult<CatalogFilterItem>
  query: CatalogQuery
  /** Caminho da página (`/categoria/velas`), base do "Limpar filtros". */
  path: string
  /** Consulta nova a cada mudança; quem usa decide quando navegar. */
  onChange: (next: CatalogQuery) => void
  /** Disponibilidades de exemplo (só no desenvolvimento); em produção nem são renderizadas. */
  showExamples?: boolean
}

/** Disponibilidades do protótipo sem dado real ainda: só exemplo, em desenvolvimento. */
const EXAMPLE_AVAILABILITY = [
  { key: 'ultimas', title: 'Últimas unidades' },
  { key: 'encomenda', title: 'Sob encomenda' },
]

/**
 * Rádio do preço: nativo (teclado e leitor de tela do navegador), com o
 * visual da caixa de seleção (`ui/checkbox`): borda de ênfase, miolo marrom
 * ao marcar e, indisponível, borda tracejada sobre fundo elevado
 * (docs/design.md, Componentes 5; nunca opacidade). Em alto contraste volta
 * ao rádio do sistema, que o modo de cores forçadas sabe desenhar.
 */
const RADIO =
  'size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-borda-enfase bg-superficie-cartao bg-clip-content p-0.75 transicao-suave checked:border-acao-primaria checked:bg-acao-primaria disabled:cursor-not-allowed disabled:border-dashed disabled:bg-superficie-elevada disabled:bg-clip-border forced-colors:appearance-auto'

const rowText = (disabled: boolean) =>
  disabled ? 'cursor-not-allowed text-texto-desabilitado' : 'cursor-pointer text-texto-primario'

function CheckRow({
  id,
  title,
  count,
  checked,
  disabled,
  example = false,
  onCheckedChange,
}: {
  id: string
  title: string
  /** Sem contagem (item de exemplo): nem o número nem o "N produtos" do leitor. */
  count?: number
  checked: boolean
  disabled: boolean
  /** Selo EXEMPLO no rótulo: o nome acessível avisa antes do clique. */
  example?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className="flex min-h-11 items-center gap-2.5">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(state) => onCheckedChange(state === true)}
      />
      <Label htmlFor={id} className={cn('min-h-11 flex-1 font-regular', rowText(disabled))}>
        <OptionText title={title} count={count} disabled={disabled} />
        <ExampleSeal show={example} className="static ml-auto px-1.5 py-0 leading-compacta" />
      </Label>
    </div>
  )
}

function RadioRow({
  name,
  title,
  count,
  checked,
  disabled = false,
  onSelect,
}: {
  name: string
  title: string
  count?: number
  checked: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 items-center gap-2.5 text-sm leading-compacta select-none',
        rowText(disabled),
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className={RADIO}
      />
      <OptionText title={title} count={count} disabled={disabled} />
    </label>
  )
}

/**
 * Coluna de filtros (`.plp-filters` de categoria.html): um `fieldset` por
 * grupo, Preço em rádio (escolha única, com "Qualquer preço"), Disponibilidade
 * e "Limpar filtros". Só o conteúdo: o painel em volta é da coluna da página
 * (a partir de `lg`) ou da gaveta do celular, que usam este mesmo componente.
 */
export function CatalogFilters({ result, query, path, onChange, showExamples = false }: Props) {
  const uid = useId()
  // Mudar filtro volta para a página 1 (como o `catalogHref`).
  const change = (patch: Partial<CatalogQuery>) => onChange({ ...query, ...patch, pagina: 1 })

  /** Liga ou desliga uma opção, mantendo a ordem do cadastro (a do grupo). */
  const toggle = (group: FacetGroup, slug: string, on: boolean) => {
    const selected = group.options
      .filter((option) => (option.slug === slug ? on : query[group.key].includes(option.slug)))
      .map((option) => option.slug)
    change({ [group.key]: selected })
  }

  return (
    <div className="flex flex-col gap-5">
      {result.groups.map((group) => (
        <FilterGroup key={group.key} legend={group.legend}>
          {group.options.map((option) => (
            <CheckRow
              key={option.slug}
              id={`${uid}-${group.key}-${option.slug}`}
              title={option.title}
              count={option.count}
              checked={query[group.key].includes(option.slug)}
              disabled={option.disabled}
              onCheckedChange={(on) => toggle(group, option.slug, on)}
            />
          ))}
        </FilterGroup>
      ))}

      {result.prices.length > 0 ? (
        <FilterGroup legend="Preço">
          <RadioRow
            name={`${uid}-preco`}
            title="Qualquer preço"
            checked={query.preco === null}
            onSelect={() => change({ preco: null })}
          />
          {result.prices.map((range) => (
            <RadioRow
              key={range.id}
              name={`${uid}-preco`}
              title={range.label}
              count={range.count}
              checked={query.preco === range.id}
              disabled={range.disabled}
              onSelect={() => change({ preco: range.id })}
            />
          ))}
        </FilterGroup>
      ) : null}

      <FilterGroup legend="Disponibilidade">
        <CheckRow
          id={`${uid}-em-estoque`}
          title="Em estoque"
          count={result.inStock.count}
          checked={query.emEstoque}
          disabled={result.inStock.disabled}
          onCheckedChange={(on) => change({ emEstoque: on })}
        />
        {/* Exemplo: sempre desmarcado e só avisa (nem endereço nem resultado mudam). */}
        {showExamples
          ? EXAMPLE_AVAILABILITY.map(({ key, title }) => (
              <CheckRow
                key={key}
                id={`${uid}-${key}`}
                title={title}
                checked={false}
                disabled={false}
                example
                onCheckedChange={() => toast.success(EXAMPLE_ITEM_TOAST)}
              />
            ))
          : null}
      </FilterGroup>

      {/* Link sem JavaScript; com ele, limpar é mais uma mudança (a gaveta só aplica em "Ver N produtos"). */}
      <Link
        href={catalogHref(path, query, NO_FILTERS)}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          change(NO_FILTERS)
        }}
        className="flex min-h-11 w-full items-center justify-center rounded-pill border border-borda-enfase px-4 text-sm font-semiforte text-texto-secundario transicao-suave hover:border-feedback-erro-texto hover:text-feedback-erro-texto"
      >
        Limpar filtros
      </Link>
    </div>
  )
}
