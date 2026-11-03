import { Slot, Slottable } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { Check } from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

/** Chip de filtro, em pill. Selecionado: contorno de 2px (borda + anel interno), peso e ícone, nunca só a cor. */
const chipVariants = cva(
  'inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-4 text-sm text-texto-primario transicao-suave',
  {
    variants: {
      selected: {
        false: 'border-borda-enfase bg-superficie-cartao font-medio hover:bg-superficie-elevada',
        true: 'border-acao-primaria bg-superficie-elevada font-semiforte ring-1 ring-inset ring-acao-primaria',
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
