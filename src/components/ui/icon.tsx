import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Copy,
  createLucideIcon,
  Info,
  LoaderCircle,
  Minus,
  Package,
  PackageOpen,
  Pause,
  Play,
  Plus,
  TriangleAlert,
  ZoomIn,
  type IconNode,
} from 'lucide-react'
import React from 'react'

import { cn } from '@/utilities/cn'

/**
 * Componente único de ícone (docs/04-frontend/design-system.md, Ícones). Só este arquivo importa
 * `lucide-react` (o lint reprova nas pastas base).
 * - 4 tamanhos: sm 16 (dentro de texto e controle), md 20 (aviso), lg 24 (destaque), xl 32
 *   (o desenho do disco de categoria, que no protótipo tem 34).
 * - 1 espessura: 1,5 px na tela em qualquer tamanho. O traço do desenho é
 *   calculado (1,5 × 24 / tamanho); o `absoluteStrokeWidth` do Lucide faz o
 *   mesmo, mas fica obsoleto na 1.x. 1,5 px é o peso do protótipo (1.8 no
 *   desenho de 24 mostrado em 18 px ≈ 1,35 px), arredondado para meio pixel.
 * - Ícone próprio entra no catálogo pela grade 24 do Lucide, com 2 px de
 *   respiro, pontas e junções redondas (o `createLucideIcon` aplica tudo).
 */
export const ICON_SIZES = { sm: 16, md: 20, lg: 24, xl: 32 } as const
export const ICON_STROKE_PX = 1.5

const SIZE_CLASS = { sm: 'size-4', md: 'size-5', lg: 'size-6', xl: 'size-8' } as const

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

/**
 * Gota (Aromaterapia), de docs/prototypes/home.html: o Lucide 1.x reescreveu o caminho (o
 * desenho ficou igual); própria, para o desenho não mudar sem aviso numa atualização.
 */
const Droplet = createLucideIcon('droplet', [
  [
    'path',
    {
      d: 'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7Z',
      key: 'drop',
    },
  ],
])

/**
 * Folha (Naturais), de docs/prototypes/home.html: o Lucide 1.x redesenhou a folha; o
 * protótipo usa o desenho antigo (o do Lucide 0.563), então fica própria.
 */
const Leaf = createLucideIcon('leaf', [
  [
    'path',
    {
      d: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z',
      key: 'blade',
    },
  ],
  ['path', { d: 'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12', key: 'stem' }],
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

/*
 * Cabeçalho, de docs/prototypes/home.html (~L1355-1437): os desenhos do
 * protótipo, não os equivalentes do Lucide (que mudam de versão em versão).
 */
/** Lupa (busca): círculo 4–18 e cabo até (20, 20). */
const Search = createLucideIcon('search', [
  ['circle', { cx: '11', cy: '11', r: '7', key: 'lens' }],
  ['path', { d: 'm20 20-3.5-3.5', key: 'handle' }],
])

/** Seta do botão "ir" da busca: x 5–19, y 6–18. */
const ArrowRight = createLucideIcon('arrow-right', [
  ['path', { d: 'M5 12h14M13 6l6 6-6 6', key: 'arrow' }],
])

/** Seta de voltar ("Voltar ao carrinho" do checkout), de docs/prototypes/checkout-entrega.html: x 5–19, y 6–18. */
const ArrowLeft = createLucideIcon('arrow-left', [
  ['path', { d: 'M19 12H5M11 18l-6-6 6-6', key: 'arrow' }],
])

/** Balão (WhatsApp): círculo de raio 9 com a ponta em (2, 22). */
const Message = createLucideIcon('message', [
  ['path', { d: 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z', key: 'bubble' }],
])

/** Coração (Favoritos): x 2–22, y 3–21. */
const Heart = createLucideIcon('heart', [
  [
    'path',
    {
      d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
      key: 'heart',
    },
  ],
])

/** Pessoa (conta): cabeça r 4 em (12, 8) e ombros até y 21. */
const User = createLucideIcon('user', [
  ['circle', { cx: '12', cy: '8', r: '4', key: 'head' }],
  ['path', { d: 'M4 21c1.5-4 5-6 8-6s6.5 2 8 6', key: 'shoulders' }],
])

/** Carrinho: alça em (2, 3), cesto até x 21 e rodas r 1,6 em y 20 (base 21,6, no respiro). */
const Cart = createLucideIcon('cart', [
  ['circle', { cx: '9', cy: '20', r: '1.6', key: 'wheel-left' }],
  ['circle', { cx: '17', cy: '20', r: '1.6', key: 'wheel-right' }],
  ['path', { d: 'M2 3h3l2.7 12h10.6L21 7H6', key: 'basket' }],
])

/** Burger (menu do celular): três linhas em y 6, 12 e 18. */
const Menu = createLucideIcon('menu', [['path', { d: 'M4 6h16M4 12h16M4 18h16', key: 'lines' }]])

/** Filtrar (botão da gaveta de filtros), de docs/prototypes/categoria.html: três linhas que encolhem. */
const Filter = createLucideIcon('filter', [
  ['path', { d: 'M3 6h18M7 12h10M10 18h4', key: 'lines' }],
])

/** Fechar (aviso, busca): x de 6 a 18. */
const Close = createLucideIcon('close', [['path', { d: 'M18 6 6 18M6 6l12 12', key: 'x' }]])

/*
 * Faixa de confiança do rodapé, de docs/prototypes/home.html (~L2528-2531).
 * O balão do WhatsApp é o `message` do cabeçalho.
 */
/** Caminhão (frete): baú x 2–14, cabine até x 22, rodas r 2 em y 18. */
const Truck = createLucideIcon('truck', [
  ['path', { d: 'M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2', key: 'box' }],
  ['path', { d: 'M15 18h-5', key: 'chassis' }],
  [
    'path',
    {
      d: 'M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14',
      key: 'cab',
    },
  ],
  ['circle', { cx: '17', cy: '18', r: '2', key: 'wheel-back' }],
  ['circle', { cx: '7', cy: '18', r: '2', key: 'wheel-front' }],
])

/** Setas em círculo (troca): dois arcos de raio 9 com as pontas em (3, 3) e (21, 21). */
const Refresh = createLucideIcon('refresh', [
  ['path', { d: 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', key: 'arc-top' }],
  ['path', { d: 'M3 3v5h5', key: 'head-top' }],
  ['path', { d: 'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16', key: 'arc-bottom' }],
  ['path', { d: 'M16 16h5v5', key: 'head-bottom' }],
])

/** Escudo com visto (pagamento seguro): x 4–20, y 2,3–22. */
const ShieldCheck = createLucideIcon('shield-check', [
  [
    'path',
    {
      d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
      key: 'shield',
    },
  ],
  ['path', { d: 'm9 12 2 2 4-4', key: 'check' }],
])

/** Estrela da nota, desenho de home.html (só nos cartões de exemplo): x 2–22, y 2–21; preenchida, como lá. */
const Star = createLucideIcon('star', [
  [
    'path',
    {
      d: 'M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z',
      fill: 'currentColor',
      key: 'star',
    },
  ],
])

/** Bússola ("Para iniciantes" em Compre por finalidade), de docs/prototypes/home.html: círculo r 10 e agulha. */
const Compass = createLucideIcon('compass', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'ring' }],
  ['path', { d: 'm16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z', key: 'needle' }],
])

/** Lixeira ("Remover" da linha do carrinho), de docs/prototypes/carrinho.html: tampa em y 6, corpo até y 22. */
const Trash = createLucideIcon('trash', [
  ['path', { d: 'M3 6h18', key: 'lid' }],
  ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', key: 'body' }],
  ['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', key: 'handle' }],
])

/*
 * Módulo "Calcular entrega" do carrinho, de docs/prototypes/carrinho.html
 * (~L1474 e ICON_SEDEX ~L2001). O PAC usa o `truck` do rodapé.
 */
/** Alfinete de mapa (rótulo do CEP e CEP calculado): gota até y 22 e furo r 3 em (12, 10). */
const MapPin = createLucideIcon('map-pin', [
  ['path', { d: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z', key: 'pin' }],
  ['circle', { cx: '12', cy: '10', r: '3', key: 'hole' }],
])

/** Raio (SEDEX, o serviço rápido): x 3–19, y 2–22. */
const Bolt = createLucideIcon('bolt', [
  ['path', { d: 'M13 2 3 14h7l-1 8 10-12h-7l1-8Z', key: 'bolt' }],
])

/** Catálogo de desenhos; a ilustração decorativa (`ui/illustration.tsx`) usa os mesmos. */
export const ICONS = {
  alert: CircleAlert,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  beads: Beads,
  bolt: Bolt,
  candle: Candle,
  cart: Cart,
  check: Check,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  close: Close,
  compass: Compass,
  copy: Copy,
  droplet: Droplet,
  filter: Filter,
  gem: Gem,
  goblet: Goblet,
  heart: Heart,
  heptagram: Heptagram,
  info: Info,
  key: Key,
  leaf: Leaf,
  loading: LoaderCircle,
  mapPin: MapPin,
  menu: Menu,
  message: Message,
  minus: Minus,
  package: Package,
  packageOpen: PackageOpen,
  pause: Pause,
  pendant: Pendant,
  play: Play,
  plus: Plus,
  refresh: Refresh,
  search: Search,
  shieldCheck: ShieldCheck,
  star: Star,
  trash: Trash,
  truck: Truck,
  user: User,
  warning: TriangleAlert,
  zoomIn: ZoomIn,
} as const

export type IconName = keyof typeof ICONS
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

/** O nome de um ícone da loja, para o que chega de fora (resposta de rota) como `unknown`. */
export const isIconName = (value: unknown): value is IconName =>
  typeof value === 'string' && Object.hasOwn(ICONS, value)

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
