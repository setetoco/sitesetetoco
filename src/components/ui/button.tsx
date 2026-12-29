'use client'

import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'

import { cn } from '@/utilities/cn'
import { Icon } from '@/components/ui/icon'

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
        // ação importante que não é compra (marrom)
        primary:
          'border border-transparent bg-acao-primaria text-texto-sobre-acao hover:bg-acao-primaria-hover active:bg-acao-primaria-ativa',
        // ação de compra (dourado): no máximo 1 por tela
        highlight:
          'border border-transparent bg-acao-destaque-forte text-texto-sobre-destaque shadow-destaque hover:bg-acao-destaque-forte-hover hover:shadow-destaque-hover active:bg-acao-destaque-forte-hover',
        // secundária (contorno)
        secondary:
          'border border-borda-enfase bg-superficie-cartao text-texto-primario hover:bg-superficie-elevada',
        // terciária
        link: 'text-acao-primaria underline underline-offset-4 hover:text-acao-primaria-hover',
        // template
        default:
          'relative shrink-0 whitespace-nowrap rounded-controle font-sans text-sm font-medio bg-primary text-primary-foreground hover:bg-acao-primaria-hover',
        outline:
          'relative shrink-0 whitespace-nowrap rounded-controle font-sans text-sm font-medio border border-input bg-card hover:bg-primary-foreground',
        ghost:
          'relative shrink-0 whitespace-nowrap rounded-controle text-texto-secundario hover:text-primary [&.active]:text-primary py-2 px-4 uppercase font-mono font-medio tracking-marcador text-xs',
        nav: 'relative shrink-0 whitespace-nowrap rounded-controle text-texto-secundario hover:text-primary [&.active]:text-primary p-0 pt-2 pb-6 uppercase font-mono font-medio tracking-marcador text-xs',
      },
      size: {
        // alvo de toque de 44/48 px
        md: 'min-h-11 px-5 py-2 text-base',
        lg: 'min-h-12 px-6 py-2.5 text-lg',
        // template
        default: 'min-h-11 px-4 py-2 has-[>svg]:px-3',
        clear: '',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'px-0' }],
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

/**
 * Visual de ação indisponível: par validado no gate (desabilitado sobre elevada)
 * + borda tracejada, para o estado não depender só da cor.
 * Só para bloqueio; `pending` mantém a cor da variante (carregando ≠ indisponível).
 */
const unavailable =
  'border-dashed border-borda-enfase bg-superficie-elevada text-texto-desabilitado shadow-none hover:bg-superficie-elevada hover:shadow-none active:bg-superficie-elevada'
/** Link bloqueado: sem fundo nem borda; cor de desabilitado e sem sublinhado. */
const unavailableLink = 'text-texto-desabilitado no-underline hover:text-texto-desabilitado'

/** Texto de carregando, igual em toda a loja. */
export const PENDING_LABEL = 'Enviando…'

export type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Envio em andamento: bloqueia, gira o ícone e troca o texto por "Enviando…". */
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
  const unavailableState = disabled || ariaDisabled === true || ariaDisabled === 'true'
  const blocked = pending || unavailableState
  // Com asChild, o Slot roda o onClick do filho antes do nosso: ele sai do filho
  // e só roda aqui, depois do bloqueio.
  const child =
    asChild && React.isValidElement<{ onClick?: React.MouseEventHandler<HTMLElement> }>(children)
      ? children
      : null
  const childOnClick = child?.props.onClick
  return (
    <Comp
      data-slot="button"
      {...props}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(
        buttonVariants({ variant, size }),
        unavailableState && !pending && (variant === 'link' ? unavailableLink : unavailable),
        pending && 'aria-disabled:cursor-progress',
        className,
      )}
      aria-disabled={blocked || undefined}
      aria-busy={pending || undefined}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        if (blocked) {
          event.preventDefault()
          return
        }
        childOnClick?.(event)
        onClick?.(event)
      }}
    >
      {child ? (
        React.cloneElement(child, { onClick: undefined })
      ) : asChild || !pending ? (
        children
      ) : (
        // Rótulo e "Enviando…" na mesma célula: o botão não muda de largura.
        <span className="grid">
          <span
            aria-hidden
            className="invisible col-start-1 row-start-1 inline-flex items-center justify-center gap-2"
          >
            {children}
          </span>
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-2">
            <Icon name="loading" className="motion-safe:animate-spin" />
            {PENDING_LABEL}
          </span>
        </span>
      )}
    </Comp>
  )
}
