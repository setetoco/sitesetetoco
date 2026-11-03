import { cva, type VariantProps } from 'class-variance-authority'
import React from 'react'

import { cn } from '@/utilities/cn'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-xs font-semiforte leading-compacta',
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

/** Selo de estado. Sempre com texto: a cor nunca carrega o estado sozinha. */
export function Badge({ tone, className, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />
}
