'use client'

import { useRouter } from 'next/navigation'
import React, { useId } from 'react'

import { ExampleSeal } from '@/components/store/ExampleSeal'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from '@/components/ui/sonner'
import { type CatalogQuery, catalogHref, type SortKey } from '@/lib/catalog/params'
import { EXAMPLE_ITEM_TOAST } from '@/lib/example'

import { useRequested, useSorter } from './CatalogNavigation.client'

/** As ordens que existem de verdade (as de avaliação são só exemplo, em dev). */
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'relevancia', label: 'Relevância' },
  { key: 'menor-preco', label: 'Menor preço' },
  { key: 'maior-preco', label: 'Maior preço' },
]

/** Ordens do protótipo sem avaliações reais: só exemplo, em desenvolvimento. */
const EXAMPLE_SORTS = [
  { key: 'mais-avaliados', label: 'Mais avaliados' },
  { key: 'melhor-nota', label: 'Melhor nota' },
]

const isSortKey = (value: string): value is SortKey => SORTS.some(({ key }) => key === value)

/**
 * "Ordenar por" (`.plp-sort` de categoria.html): `ui/select` com rótulo
 * visível. Trocar a ordem muda o endereço (volta à página 1, filtros ficam)
 * sem rolar a página: o foco segue no controle. Com a coluna de filtros
 * registrada (`CatalogNavigation`), é ela quem navega, para a ordem compor com
 * a escolha pendente dela em vez de desfazê-la; sem ela, parte do último pedido
 * a caminho (`requested`) ou do endereço. O valor mostrado também é o pedido
 * (ou o endereço): se mostrasse só o endereço, voltar à ordem anterior antes da
 * resposta não seria mudança para o Radix e a última escolha se perderia. Com
 * `showExamples`, as ordens por avaliação aparecem com o selo e só avisam: o
 * valor é controlado, então a escolha volta à anterior.
 */
export function SortSelect({
  query,
  path,
  showExamples = false,
}: {
  query: CatalogQuery
  path: string
  /** Só no desenvolvimento (`isExampleOnlyVisible`); em produção nem é renderizado. */
  showExamples?: boolean
}) {
  const router = useRouter()
  const sorter = useSorter()
  const { requested, request } = useRequested()
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm font-regular text-texto-secundario">
        Ordenar por
      </Label>
      <Select
        value={(requested ?? query).ordem}
        onValueChange={(value) => {
          if (isSortKey(value)) {
            const viaColumn = sorter?.current
            if (viaColumn) viaColumn(value)
            else {
              const next = { ...(requested ?? query), ordem: value, pagina: 1 }
              request(next)
              router.push(catalogHref(path, next), { scroll: false })
            }
          } else if (EXAMPLE_SORTS.some(({ key }) => key === value)) {
            toast.success(EXAMPLE_ITEM_TOAST)
          }
        }}
      >
        <SelectTrigger
          id={id}
          className="rounded-pill border-borda-enfase bg-superficie-cartao px-3.5 text-sm text-texto-primario"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map(({ key, label }) => (
            <SelectItem key={key} value={key}>
              {label}
            </SelectItem>
          ))}
          {showExamples
            ? EXAMPLE_SORTS.map(({ key, label }) => (
                // `textValue`: a busca por letra do Select usa só o nome, sem o selo.
                <SelectItem key={key} value={key} textValue={label}>
                  {label}
                  <ExampleSeal show className="static px-1.5 py-0 leading-compacta" />
                </SelectItem>
              ))
            : null}
        </SelectContent>
      </Select>
    </div>
  )
}
