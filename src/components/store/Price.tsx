import React from 'react'

import { formatBRL } from '@/lib/locale'
import { cn } from '@/utilities/cn'

type Props = {
  /** Valor em centavos (como o plugin de e-commerce guarda). */
  cents: number
  as?: 'span' | 'p'
  className?: string
}

export function Price({ cents, as: Tag = 'span', className }: Props) {
  return <Tag className={cn('tnum font-semiforte text-texto-primario', className)}>{formatBRL(cents)}</Tag>
}
