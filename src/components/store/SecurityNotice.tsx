import { TriangleAlert } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

type Props = {
  title?: string
  /** Texto do aviso: vem do cadastro do produto (CDC art. 31). Sem texto, não renderizar. */
  children: React.ReactNode
  className?: string
}

/** Aviso de segurança do produto. Bloco sério, sem alarme: par de aviso do gate. */
export function SecurityNotice({ title = 'Aviso de segurança', children, className }: Props) {
  return (
    <div
      role="note"
      aria-label={title}
      className={cn(
        'flex gap-3 rounded-controle border-l-4 border-feedback-aviso-texto bg-feedback-aviso-fundo p-4 text-sm text-feedback-aviso-texto',
        className,
      )}
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1">
        <strong className="font-semiforte">{title}</strong>
        <div>{children}</div>
      </div>
    </div>
  )
}
