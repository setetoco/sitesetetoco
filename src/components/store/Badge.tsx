import { cva, type VariantProps } from 'class-variance-authority'
import React from 'react'

import { cn } from '@/utilities/cn'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-0.5 text-xs font-semiforte leading-compacta',
  {
    variants: {
      tone: {
        neutral: 'bg-superficie-elevada text-texto-primario',
        success: 'bg-feedback-sucesso-fundo text-feedback-sucesso-texto',
        warning: 'bg-feedback-aviso-fundo text-feedback-aviso-texto',
        error: 'bg-feedback-erro-fundo text-feedback-erro-texto',
        info: 'bg-feedback-info-fundo text-feedback-info-texto',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>

/** Tons que são estado do produto ganham o ponto de status de produto.html. */
const STATUS_TONES = new Set(['success', 'warning', 'error'])

/** Selo de estado. Sempre com texto: a cor nunca carrega o estado sozinha. Nunca quebra linha. */
export function Badge({ tone, className, children, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props}>
      {tone && STATUS_TONES.has(tone) ? (
        <span data-slot="badge-dot" aria-hidden className="size-1.5 rounded-pill bg-current" />
      ) : null}
      {children}
    </span>
  )
}
