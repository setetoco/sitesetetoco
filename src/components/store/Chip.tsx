import { Slot, Slottable } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { Check } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

/**
 * Chip de filtro, em pill (como `.var-chip` de produto.html). Selecionado:
 * preenchido de marrom com texto claro + check, então o estado não depende só
 * da cor. Mesmo peso nos dois estados: o texto não "pula" ao selecionar.
 */
const chipVariants = cva(
  'inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-4 text-sm font-medio transicao-suave',
  {
    variants: {
      selected: {
        false:
          'border-borda-enfase bg-superficie-cartao text-texto-primario hover:bg-superficie-elevada',
        true: 'border-acao-primaria bg-acao-primaria text-texto-sobre-acao hover:border-acao-primaria-hover hover:bg-acao-primaria-hover',
      },
    },
    defaultVariants: { selected: false },
  },
)

type Props = Omit<React.ComponentProps<'button'>, 'aria-pressed'> & {
  selected?: boolean
  /** Renderiza o filho (ex.: link de filtro, que funciona sem JS) com o visual do chip. */
  asChild?: boolean
}

/** Botão alterna com `aria-pressed`; com `asChild` (link), o atual leva `aria-current`. */
export function Chip({ selected = false, asChild = false, className, children, ...props }: Props) {
  const Comp = asChild ? Slot : 'button'
  const state = asChild
    ? { 'aria-current': selected ? ('true' as const) : undefined }
    : { 'aria-pressed': selected, type: props.type ?? ('button' as const) }
  return (
    <Comp {...props} {...state} className={cn(chipVariants({ selected }), className)}>
      {selected ? <Check aria-hidden className="size-4" /> : null}
      <Slottable>{children}</Slottable>
    </Comp>
  )
}
