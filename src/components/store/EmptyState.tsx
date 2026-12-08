import React from 'react'

import { cn } from '@/utilities/cn'
import { Icon, type IconName } from '@/components/ui/icon'

type Props = {
  title: string
  /** Explica o que houve, sem culpar. */
  children?: React.ReactNode
  /** Próximo passo (obrigatório: estado vazio nunca é beco sem saída). */
  action: React.ReactNode
  /** Nível do título: `h1` quando o estado é a página inteira (404, erro). */
  as?: 'h1' | 'h2' | 'h3'
  /** Desenho decorativo: caixa aberta (lista vazia) por padrão; 404 e erro passam o deles. */
  icon?: IconName
  className?: string
}

/** Estado vazio: acolhe e mostra o próximo passo (docs/04-frontend/imagens.md, Estados 1). */
export function EmptyState({
  title,
  children,
  action,
  as: Heading = 'h2',
  icon = 'packageOpen',
  className,
}: Props) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 rounded-cartao bg-superficie-elevada px-6 py-10 text-center',
        className,
      )}
    >
      {/* Quadro de ícone: o ícone fica em 24 px (escala única) e o quadro dá o peso. */}
      <span className="flex size-12 items-center justify-center rounded-pill bg-superficie-cartao text-texto-secundario">
        <Icon name={icon} size="lg" />
      </span>
      <Heading className="font-display text-xl font-semiforte leading-titulo text-texto-primario">
        {title}
      </Heading>
      {children ? <p className="max-w-prose text-base text-texto-secundario">{children}</p> : null}
      <div className="mt-2">{action}</div>
    </div>
  )
}
