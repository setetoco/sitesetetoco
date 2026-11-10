import React from 'react'

import { cn } from '@/utilities/cn'
import { Icon } from '@/components/ui/icon'

type Props = {
  title?: string
  /** Texto do aviso: vem do cadastro do produto (CDC art. 31). Sem texto, não renderizar. */
  children: React.ReactNode
  className?: string
}

/**
 * Aviso de segurança do produto (o `.aviso-cdc` de produto.html): fio em volta,
 * mais grosso à esquerda, e o título em caixa alta. Bloco sério, sem alarme: par
 * de aviso do gate.
 */
export function SecurityNotice({ title = 'Aviso de segurança', children, className }: Props) {
  return (
    <div
      role="note"
      aria-label={title}
      className={cn(
        'flex gap-3 rounded-controle border border-l-4 border-feedback-aviso-texto bg-feedback-aviso-fundo px-4 py-3.5 text-sm text-feedback-aviso-texto',
        className,
      )}
    >
      <Icon name="warning" size="md" className="mt-0.5 shrink-0" />
      <div className="flex flex-col gap-0.5">
        <strong className="font-forte tracking-marcador uppercase">{title}</strong>
        <div>{children}</div>
      </div>
    </div>
  )
}
