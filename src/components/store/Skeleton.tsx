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
 * 2 linhas, preço): quando o card chega, nada pula. Decorativo para o leitor.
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
      <div className="esqueleto aspect-square w-full" />
      <div className="flex flex-1 flex-col gap-1 p-3 md:p-4">
        <Line className="text-xs" bar="h-2.5 w-16" />
        <div className="flex min-h-[2lh] flex-col text-sm leading-compacta md:text-base">
          <Line className="" bar="h-3 w-full" />
          <Line className="" bar="h-3 w-2/3" />
        </div>
        <Line className="mt-auto pt-1 text-base box-content" bar="h-4 w-20" />
      </div>
    </div>
  )
}

/** Grade carregando: anuncia uma vez (status educado) e reserva o espaço dos cards. */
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
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>
            <ProductCardSkeleton />
          </li>
        ))}
      </ul>
    </div>
  )
}
