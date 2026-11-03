import { brand } from '@/lib/brand'
import { cn } from '@/utilities/cn'

import { LOGO_GEOMETRY } from './logoGeometry.generated'

type Props = {
  className?: string
  /** `inverse` para superfícies escuras (cabeçalho, rodapé). */
  tone?: 'default' | 'inverse'
}

/** Cores por token. Em fundo claro, dourado como desenho/texto é `destaque-texto`. */
const TONES = {
  default: {
    mark: 'stroke-destaque-texto',
    accent: 'fill-destaque-texto',
    name: 'fill-texto-primario',
    tagline: 'fill-destaque-texto',
  },
  inverse: {
    mark: 'stroke-destaque-marca',
    accent: 'fill-destaque-marca',
    name: 'fill-texto-inverso',
    tagline: 'fill-destaque-texto-inverso',
  },
} as const

/**
 * Logo fixo (símbolo + nome + slogan), com o texto em contorno: gerado por
 * `pnpm brand` a partir de src/lib/brand.ts. Inline para não custar uma
 * requisição; o nome da loja é o nome acessível.
 */
export function Logo({ className, tone = 'default' }: Props) {
  const { viewBox, width, height, mark, accent, name, tagline } = LOGO_GEOMETRY
  const colors = TONES[tone]
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width={width}
      height={height}
      role="img"
      aria-label={brand.name}
      className={cn('h-auto max-w-full shrink-0', className)}
    >
      <title>{brand.name}</title>
      <path
        transform={mark.transform}
        d={mark.d}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className={colors.mark}
      />
      {accent ? <path d={accent} className={colors.accent} /> : null}
      <path d={name} className={colors.name} />
      <path d={tagline} className={colors.tagline} />
    </svg>
  )
}
