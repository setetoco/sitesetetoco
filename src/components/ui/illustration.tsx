import React from 'react'

import { ICONS, type IconName } from '@/components/ui/icon'
import { cn } from '@/utilities/cn'

/**
 * Ilustração decorativa ≠ ícone (docs/04-frontend/design-system.md, Ícones). O mesmo desenho do
 * catálogo de `ui/icon.tsx` (grade 24, pontas redondas), nos tamanhos grandes
 * do protótipo: o desenho provisório que ocupa o lugar da foto (`.fin-media`,
 * `.b-media`, `.story-media` de home.html) e a marca-d'água da newsletter
 * (`.marca-dagua`). Sempre fora do leitor de tela: não há rótulo possível
 * (quem precisa de nome usa `Icon` com `label`). Traço por tamanho (no
 * desenho de 24): cartão 1.3, unificado (nos cartões de 52–64 px o protótipo
 * varia de 1.2 a 1.5; aqui todos têm 56 px e um traço só), painel 1.1
 * (110 px), marca-d'água 0.6 (o 0.8 do protótipo na grade de 32, 220 px) e
 * fundo da página 0.45 (o 0.6 do protótipo na grade de 32, 520 px: o
 * `body::after` de checkout-entrega.html).
 * A cor vem do `text-*` de quem usa (o protótipo: `gold-300`,
 * `destaque-texto-inverso`). `lucide-react` segue importado só em `ui/icon`.
 */
export const ILLUSTRATION_SIZES = {
  card: { px: 56, strokeWidth: 1.3 },
  panel: { px: 110, strokeWidth: 1.1 },
  watermark: { px: 220, strokeWidth: 0.6 },
  backdrop: { px: 520, strokeWidth: 0.45 },
} as const

const SIZE_CLASS = {
  card: 'size-14',
  panel: 'size-27.5',
  watermark: 'size-55',
  backdrop: 'size-130',
} as const

type Props = Omit<
  React.SVGProps<SVGSVGElement>,
  'ref' | 'width' | 'height' | 'strokeWidth' | 'aria-label' | 'role'
> & {
  name: IconName
  size: keyof typeof ILLUSTRATION_SIZES
}

export function Illustration({ name, size, className, ...props }: Props) {
  const Glyph = ICONS[name]
  const { px, strokeWidth } = ILLUSTRATION_SIZES[size]
  return (
    <Glyph
      {...props}
      data-slot="illustration"
      size={px}
      strokeWidth={strokeWidth}
      className={cn(SIZE_CLASS[size], className)}
      aria-hidden
      focusable={false}
    />
  )
}
