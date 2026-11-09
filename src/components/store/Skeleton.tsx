'use client'

import { useEffect, useState } from 'react'

import { cn } from '@/utilities/cn'

/** Linha de texto falsa: a caixa tem a altura da linha real (1lh), o bloco fica dentro. */
function Line({ className, bar }: { className: string; bar: string }) {
  return (
    <span className={cn('flex h-[1lh] items-center', className)}>
      <span className={cn('esqueleto rounded-miudo', bar)} />
    </span>
  )
}

/**
 * Esqueleto do ProductCard com as mesmas caixas (foto 1:1, categoria, nome em
 * 2 linhas, preço e linha do Pix): quando o card chega, nada pula. Decorativo para o leitor.
 */
export function ProductCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      data-slot="card-skeleton"
      aria-hidden
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-cartao border border-borda-padrao bg-superficie-cartao',
        className,
      )}
    >
      <div className="esqueleto aspect-produto w-full" />
      <div className="flex flex-1 flex-col gap-1 p-3 md:p-4">
        <Line className="text-xs" bar="h-2.5 w-16" />
        <div className="flex min-h-[2lh] flex-col text-sm leading-compacta md:text-base">
          <Line className="" bar="h-3 w-full" />
          <Line className="" bar="h-3 w-2/3" />
        </div>
        <div className="mt-auto flex flex-col pt-1">
          <Line className="text-base" bar="h-4 w-20" />
          <Line className="text-xs" bar="h-2.5 w-24" />
        </div>
      </div>
    </div>
  )
}

/**
 * Grade carregando: anuncia uma vez e reserva o espaço dos cards.
 * A região viva (status, educada) nasce vazia e o texto entra depois de montar:
 * leitor de tela anuncia mudança, não conteúdo que já nasce junto com a região.
 * Sem `aria-busy` nela (cala o anúncio). Os blocos ficam fora, ocultos do leitor.
 */
export function ProductGridSkeleton({
  count,
  label,
  className,
  gridClassName = 'grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4',
}: {
  count: number
  label: string
  className?: string
  /** Classes da grade, as mesmas da grade real (padrão: vitrine da home; catálogo: `CATALOG_GRID_CLASS`). */
  gridClassName?: string
}) {
  const [announced, setAnnounced] = useState('')
  useEffect(() => {
    // Num momento separado da criação da região: o leitor registra a região vazia
    // e anuncia a mudança.
    const id = setTimeout(() => setAnnounced(label), 0)
    return () => clearTimeout(id)
  }, [label])
  return (
    <div className={className}>
      <span role="status" className="sr-only">
        {announced}
      </span>
      <ul aria-hidden className={gridClassName}>
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>
            <ProductCardSkeleton />
          </li>
        ))}
      </ul>
    </div>
  )
}
