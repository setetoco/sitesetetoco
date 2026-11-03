import React from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  as?: 'h1' | 'h2' | 'h3'
  /** Linha pequena acima do título (categoria, contexto). */
  eyebrow?: string
  className?: string
  children: React.ReactNode
}

export function SectionTitle({ as: Tag = 'h2', eyebrow, className, children }: Props) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {eyebrow ? (
        <p className="text-xs font-semiforte uppercase tracking-sobretitulo text-destaque-texto">
          {eyebrow}
        </p>
      ) : null}
      <Tag className="font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl">
        {children}
      </Tag>
    </div>
  )
}
