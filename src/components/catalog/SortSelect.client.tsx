'use client'

import { useRouter } from 'next/navigation'
import React, { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type CatalogQuery, catalogHref, type SortKey } from '@/lib/catalog/params'

/** As ordens que existem de verdade (as de avaliação são só exemplo, em dev). */
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'relevancia', label: 'Relevância' },
  { key: 'menor-preco', label: 'Menor preço' },
  { key: 'maior-preco', label: 'Maior preço' },
]

const isSortKey = (value: string): value is SortKey => SORTS.some(({ key }) => key === value)

/**
 * "Ordenar por" (`.plp-sort` de categoria.html): `ui/select` com rótulo
 * visível. Trocar a ordem muda o endereço (volta à página 1, filtros ficam)
 * sem rolar a página: o foco segue no controle.
 */
export function SortSelect({ query, path }: { query: CatalogQuery; path: string }) {
  const router = useRouter()
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm font-regular text-texto-secundario">
        Ordenar por
      </Label>
      <Select
        value={query.ordem}
        onValueChange={(value) => {
          if (isSortKey(value))
            router.push(catalogHref(path, query, { ordem: value }), { scroll: false })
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
        </SelectContent>
      </Select>
    </div>
  )
}
