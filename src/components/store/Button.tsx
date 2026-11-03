'use client'

import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-controle font-texto font-semiforte leading-compacta transicao-suave aria-disabled:cursor-not-allowed [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-acao-primaria text-texto-sobre-acao hover:bg-acao-primaria-hover active:bg-acao-primaria-ativa',
        highlight:
          'bg-acao-destaque text-texto-sobre-destaque hover:bg-acao-destaque-hover active:bg-acao-destaque-hover',
        'highlight-strong':
          'bg-acao-destaque-forte text-texto-sobre-destaque hover:bg-acao-destaque-forte-hover active:bg-acao-destaque-forte-hover',
        secondary:
          'border border-borda-enfase bg-superficie-cartao text-texto-primario hover:bg-superficie-elevada',
        link: 'text-acao-primaria underline underline-offset-4 hover:text-acao-primaria-hover',
      },
      size: {
        md: 'min-h-11 px-5 py-2 text-base',
        lg: 'min-h-12 px-6 py-2.5 text-lg',
      },
    },
    // Altura mínima vem do tamanho (44/48 px), acima do piso de 24 px.
    compoundVariants: [{ variant: 'link', className: 'px-0' }],
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

/** Visual de ação indisponível: par validado no gate (desabilitado × elevada). */
const unavailable = 'bg-superficie-elevada text-texto-desabilitado hover:bg-superficie-elevada'

export type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Envio em andamento: `aria-disabled` (o foco não cai no body) + indicador inline. */
    pending?: boolean
  }

export function Button({
  asChild = false,
  pending = false,
  variant,
  size,
  className,
  children,
  onClick,
  type,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  const blocked = pending || props['aria-disabled'] === true || props['aria-disabled'] === 'true'
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), blocked && variant !== 'link' && unavailable, className)}
      aria-disabled={blocked || undefined}
      aria-busy={pending || undefined}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        if (blocked) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {pending ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : null}
          {children}
        </>
      )}
    </Comp>
  )
}
