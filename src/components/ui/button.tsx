'use client'

import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import * as React from 'react'

import { cn } from '@/utilities/cn'

/**
 * Único botão da loja. Código novo passa `variant` e `size` da loja:
 * primary | highlight | secondary | link · md | lg.
 * `default`, `outline`, `ghost`, `nav` e os tamanhos `default`/`clear`
 * são do template e saem quando as páginas dele forem refeitas.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-controle font-texto font-semiforte leading-compacta transicao-suave aria-disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        primary:
          'bg-acao-primaria text-texto-sobre-acao hover:bg-acao-primaria-hover active:bg-acao-primaria-ativa',
        // CTA dourado único da loja
        highlight:
          'bg-acao-destaque-forte text-texto-sobre-destaque hover:bg-acao-destaque-forte-hover active:bg-acao-destaque-forte-hover',
        secondary:
          'border border-borda-enfase bg-superficie-cartao text-texto-primario hover:bg-superficie-elevada',
        link: 'text-acao-primaria underline underline-offset-4 hover:text-acao-primaria-hover',
        // template
        default:
          'relative shrink-0 whitespace-nowrap rounded-md font-sans text-sm font-medium bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
        outline:
          'relative shrink-0 whitespace-nowrap rounded-md font-sans text-sm font-medium border border-input bg-card shadow-xs hover:bg-primary-foreground',
        ghost:
          'relative shrink-0 whitespace-nowrap rounded-md text-primary/50 hover:text-primary [&.active]:text-primary py-2 px-4 uppercase font-mono font-medium tracking-widest text-xs',
        nav: 'relative shrink-0 whitespace-nowrap rounded-md text-primary/50 hover:text-primary [&.active]:text-primary p-0 pt-2 pb-6 uppercase font-mono font-medium tracking-widest text-xs',
      },
      size: {
        // alvo de toque de 44/48 px
        md: 'min-h-11 px-5 py-2 text-base',
        lg: 'min-h-12 px-6 py-2.5 text-lg',
        // template
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        clear: '',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'px-0' }],
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

/** Visual de ação indisponível: par validado no gate (desabilitado sobre elevada). */
const unavailable = 'bg-superficie-elevada text-texto-desabilitado hover:bg-superficie-elevada'

export type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Envio em andamento: bloqueia e mostra o indicador inline. */
    pending?: boolean
  }

/**
 * Bloqueio sempre por `aria-disabled` (o botão segue focável e anunciado):
 * `disabled`, `aria-disabled` e `pending` bloqueiam clique e envio de formulário,
 * e nenhuma prop desfaz o bloqueio.
 */
export function Button({
  asChild = false,
  pending = false,
  disabled = false,
  variant,
  size,
  className,
  children,
  onClick,
  type,
  'aria-disabled': ariaDisabled,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  const blocked = pending || disabled || ariaDisabled === true || ariaDisabled === 'true'
  return (
    <Comp
      data-slot="button"
      {...props}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(
        buttonVariants({ variant, size }),
        blocked && variant !== 'link' && unavailable,
        className,
      )}
      aria-disabled={blocked || undefined}
      aria-busy={pending || undefined}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        if (blocked) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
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
