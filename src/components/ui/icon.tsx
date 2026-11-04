import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  createLucideIcon,
  Droplet,
  Heart,
  Leaf,
  LoaderCircle,
  Menu,
  MessageCircle,
  Minus,
  Package,
  PackageOpen,
  Pause,
  Play,
  Plus,
  Search,
  ShoppingCart,
  TriangleAlert,
  UserRound,
  X,
  type IconNode,
} from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

/**
 * Componente único de ícone (docs/design.md, Ícones). Só este arquivo importa
 * `lucide-react` (o lint reprova nas pastas base).
 * - 3 tamanhos: sm 16 (dentro de texto e controle), md 20 (aviso), lg 24 (destaque).
 * - 1 espessura: 1,5 px na tela em qualquer tamanho. O traço do desenho é
 *   calculado (1,5 × 24 / tamanho); o `absoluteStrokeWidth` do Lucide faz o
 *   mesmo, mas fica obsoleto na 1.x. 1,5 px é o peso do protótipo (1.8 no
 *   desenho de 24 mostrado em 18 px ≈ 1,35 px), arredondado para meio pixel.
 * - Ícone próprio entra no catálogo pela grade 24 do Lucide, com 2 px de
 *   respiro, pontas e junções redondas (o `createLucideIcon` aplica tudo).
 */
export const ICON_SIZES = { sm: 16, md: 20, lg: 24 } as const
export const ICON_STROKE_PX = 1.5

const SIZE_CLASS = { sm: 'size-4', md: 'size-5', lg: 'size-6' } as const

/** Heptagrama {7/3} da marca na grade do Lucide: centro 12, raio 10. */
function heptagramNode(): IconNode {
  const points = Array.from({ length: 7 }, (_, k) => {
    const angle = ((-90 + (k * 3 * 360) / 7) * Math.PI) / 180
    return `${(12 + 10 * Math.cos(angle)).toFixed(2)} ${(12 + 10 * Math.sin(angle)).toFixed(2)}`
  })
  return [['path', { d: `M${points.join(' ')}Z`, key: 'heptagram' }]]
}

const Heptagram = createLucideIcon('heptagram', heptagramNode())

/** Taça (Firmas), de docs/prototypes/home.html: x 6–18, y 3–21. */
const Goblet = createLucideIcon('goblet', [
  ['path', { d: 'M6 3h12v3a6 6 0 0 1-12 0V3Z', key: 'cup' }],
  ['path', { d: 'M12 12v6', key: 'stem' }],
  ['path', { d: 'M8 21h8', key: 'base' }],
  ['path', { d: 'M12 18a3 3 0 0 0-3 3h6a3 3 0 0 0-3-3Z', key: 'foot' }],
])

/** Pingente (Pingentes), de docs/prototypes/home.html: alça, medalha e estrela; x 6–18, y 3–19. */
const Pendant = createLucideIcon('pendant', [
  ['path', { d: 'm9 3 3 4 3-4', key: 'loop' }],
  ['circle', { cx: '12', cy: '13', r: '6', key: 'medal' }],
  [
    'path',
    { d: 'M12 10.5l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 12.6l2-.3z', key: 'star' },
  ],
])

/**
 * Gema (Pedrarias), de docs/prototypes/home.html: o Lucide 0.563 redesenhou a
 * gema e a chave; o protótipo usa os desenhos antigos, então ficam próprios.
 */
const Gem = createLucideIcon('gem', [
  ['path', { d: 'M6 3h12l4 6-10 13L2 9Z', key: 'stone' }],
  ['path', { d: 'M11 3 8 9l4 13 4-13-3-6', key: 'facets' }],
  ['path', { d: 'M2 9h20', key: 'girdle' }],
])

/** Chave (Chaveiros), de docs/prototypes/home.html: argola x 2–13, y 10–21; dentes até (22, 7). */
const Key = createLucideIcon('key', [
  ['circle', { cx: '7.5', cy: '15.5', r: '5.5', key: 'bow' }],
  ['path', { d: 'm21 2-9.6 9.6', key: 'shaft' }],
  ['path', { d: 'm15.5 7.5 3 3L22 7l-3-3', key: 'bit' }],
])

/** Vela (Velas), de docs/prototypes/home.html: chama de y 2 e corpo até y 22 (no limite do respiro). */
const Candle = createLucideIcon('candle', [
  ['path', { d: 'M12 2c1.5 2 3 3.5 3 5.5a3 3 0 0 1-6 0C9 5.5 10.5 4 12 2Z', key: 'flame' }],
  ['path', { d: 'M8 12h8v9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-9Z', key: 'body' }],
])

/**
 * Colar de contas (Guias), de docs/prototypes/home.html, subido 0,2 para a
 * última conta (cy 20,6 + r 1,6 = 22,2) caber no respiro de 2 px.
 */
const Beads = createLucideIcon('beads', [
  ['path', { d: 'M4 4.8c2 3 4.5 4.5 8 4.5S18 7.8 20 4.8', key: 'strand' }],
  ['circle', { cx: '12', cy: '13.8', r: '1.6', key: 'bead-1' }],
  ['circle', { cx: '7.6', cy: '12', r: '1.6', key: 'bead-2' }],
  ['circle', { cx: '16.4', cy: '12', r: '1.6', key: 'bead-3' }],
  ['circle', { cx: '9.6', cy: '17.2', r: '1.6', key: 'bead-4' }],
  ['circle', { cx: '14.4', cy: '17.2', r: '1.6', key: 'bead-5' }],
  ['circle', { cx: '12', cy: '20.4', r: '1.6', key: 'bead-6' }],
])

const ICONS = {
  alert: CircleAlert,
  arrowRight: ArrowRight,
  beads: Beads,
  candle: Candle,
  cart: ShoppingCart,
  check: Check,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  close: X,
  droplet: Droplet,
  gem: Gem,
  goblet: Goblet,
  heart: Heart,
  heptagram: Heptagram,
  key: Key,
  leaf: Leaf,
  loading: LoaderCircle,
  menu: Menu,
  message: MessageCircle,
  minus: Minus,
  package: Package,
  packageOpen: PackageOpen,
  pause: Pause,
  pendant: Pendant,
  play: Play,
  plus: Plus,
  search: Search,
  user: UserRound,
  warning: TriangleAlert,
} as const

export type IconName = keyof typeof ICONS
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

type Props = Omit<React.SVGProps<SVGSVGElement>, 'ref' | 'width' | 'height' | 'strokeWidth'> & {
  name: IconName
  size?: keyof typeof ICON_SIZES
  /** Sem rótulo, o ícone é decorativo e fica oculto do leitor de tela. */
  label?: string
}

export function Icon({ name, size = 'sm', label, className, ...props }: Props) {
  const Glyph = ICONS[name]
  const px = ICON_SIZES[size]
  return (
    <Glyph
      {...props}
      size={px}
      strokeWidth={(ICON_STROKE_PX * 24) / px}
      className={cn(SIZE_CLASS[size], className)}
      {...(label
        ? { role: 'img', 'aria-label': label, 'aria-hidden': undefined }
        : { 'aria-hidden': true, focusable: false })}
    />
  )
}
