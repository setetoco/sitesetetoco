'use client'

import { useEffect, useState } from 'react'

import { cn } from '@/utilities/cn'

/**
 * Linha de texto falsa: a caixa tem a altura da linha real (1lh da letra dela ou
 * da caixa em volta), o bloco fica dentro.
 */
export function SkeletonText({ className, bar }: { className?: string; bar: string }) {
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
        <SkeletonText className="text-xs" bar="h-2.5 w-16" />
        <div className="flex min-h-[2lh] flex-col text-sm leading-compacta md:text-base">
          <SkeletonText bar="h-3 w-full" />
          <SkeletonText bar="h-3 w-2/3" />
        </div>
        <div className="mt-auto flex flex-col pt-1">
          <SkeletonText className="text-base" bar="h-4 w-20" />
          <SkeletonText className="text-xs" bar="h-2.5 w-24" />
        </div>
      </div>
      {/* No toque, o botão do card fica abaixo do preço (CARD_ACTION_CLASS); com mouse, sobre a foto. */}
      <div className="esqueleto mx-3 mb-3 h-11 rounded-controle md:mx-4 md:mb-4 [@media(hover:hover)]:hidden" />
    </div>
  )
}

/**
 * Anuncia uma vez que algo carrega ("Carregando…"), só para o leitor de tela; o
 * único anúncio de todo esqueleto da loja. A região viva (status, educada) nasce
 * vazia e o texto entra depois de montar: leitor de tela anuncia mudança, não
 * conteúdo que já nasce junto com a região. Sem `aria-busy` nela (cala o
 * anúncio). Os blocos do esqueleto ficam fora, ocultos do leitor.
 */
export function LoadingAnnouncer({ label = 'Carregando…' }: { label?: string }) {
  const [announced, setAnnounced] = useState('')
  useEffect(() => {
    // Num momento separado da criação da região: o leitor registra a região vazia
    // e anuncia a mudança.
    const id = setTimeout(() => setAnnounced(label), 0)
    return () => clearTimeout(id)
  }, [label])
  // Só o texto de agora: o que saiu (ou trocou) some na hora, sem esperar o relógio.
  return (
    <span role="status" className="sr-only">
      {announced === label ? announced : ''}
    </span>
  )
}

/** Grade carregando: anuncia uma vez (`LoadingAnnouncer`) e reserva o espaço dos cards. */
export function ProductGridSkeleton({
  count,
  label,
  className,
}: {
  count: number
  label: string
  className?: string
}) {
  return (
    <div className={className}>
      <LoadingAnnouncer label={label} />
      {/* A grade da vitrine da home (a mesma da grade real: nada pula). */}
      <ul aria-hidden className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>
            <ProductCardSkeleton />
          </li>
        ))}
      </ul>
    </div>
  )
}
