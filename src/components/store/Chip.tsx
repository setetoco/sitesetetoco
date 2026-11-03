import { Check } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { cn } from '@/utilities/cn'

const base =
  'inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-4 text-sm text-texto-primario transicao-suave'
const idle = 'border-borda-enfase bg-superficie-cartao font-medio hover:bg-superficie-elevada'
// Selecionado: contorno de 2px (borda + anel interno, sem mudar o tamanho)
// + peso + ícone — nunca só a cor.
const active =
  'border-acao-primaria bg-superficie-elevada font-semiforte ring-1 ring-inset ring-acao-primaria'

type CommonProps = { selected?: boolean; className?: string; children: React.ReactNode }
type ButtonChipProps = CommonProps & { href?: never; onClick?: () => void }
type LinkChipProps = CommonProps & { href: string; onClick?: never }

export function Chip({ selected = false, className, children, ...rest }: ButtonChipProps | LinkChipProps) {
  const classes = cn(base, selected ? active : idle, className)
  const content = (
    <>
      {selected ? <Check aria-hidden className="size-4" /> : null}
      {children}
    </>
  )
  if ('href' in rest && rest.href) {
    return (
      <Link href={rest.href} className={classes} aria-current={selected ? 'true' : undefined}>
        {content}
      </Link>
    )
  }
  return (
    <button type="button" className={classes} aria-pressed={selected} onClick={rest.onClick}>
      {content}
    </button>
  )
}
