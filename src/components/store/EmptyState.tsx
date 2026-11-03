import { PackageOpen } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  title: string
  /** Explica o que houve, sem culpar. */
  children?: React.ReactNode
  /** Próximo passo (obrigatório: estado vazio nunca é beco sem saída). */
  action: React.ReactNode
  as?: 'h2' | 'h3'
  className?: string
}

/** Estado vazio: acolhe e mostra o próximo passo (docs/design.md, Estados 1). */
export function EmptyState({ title, children, action, as: Heading = 'h2', className }: Props) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-cartao bg-superficie-elevada px-6 py-10 text-center',
        className,
      )}
    >
      <PackageOpen aria-hidden className="size-10 text-texto-secundario" />
      <Heading className="font-display text-xl font-semiforte leading-titulo text-texto-primario">
        {title}
      </Heading>
      {children ? <p className="max-w-prose text-base text-texto-secundario">{children}</p> : null}
      <div className="mt-2">{action}</div>
    </div>
  )
}
