import React from 'react'

import { brand } from '@/lib/brand'
import { cn } from '@/utilities/cn'

import { LogoMark } from './LogoMark'

type Props = {
  className?: string
  /** `inverse` para superfícies escuras (cabeçalho, rodapé). */
  tone?: 'default' | 'inverse'
}

/** Lockup: símbolo + "7 Toco" (Lora) + tagline. Texto real, selecionável. */
export function Logo({ className, tone = 'default' }: Props) {
  const inverse = tone === 'inverse'
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark
        className={cn('size-9 shrink-0', inverse ? 'text-destaque-marca' : 'text-acao-primaria')}
      />
      <span className="flex flex-col leading-titulo">
        <span
          className={cn(
            'font-display text-2xl font-semiforte',
            inverse ? 'text-texto-inverso' : 'text-texto-primario',
          )}
        >
          {brand.shortName}
        </span>
        <span
          className={cn(
            'text-xs tracking-assinatura',
            inverse ? 'text-destaque-texto-inverso' : 'text-texto-secundario',
          )}
        >
          {brand.tagline}
        </span>
      </span>
    </span>
  )
}
