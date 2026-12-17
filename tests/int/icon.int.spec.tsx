import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { Icon, ICON_NAMES, ICON_SIZES, ICON_STROKE_PX, type IconName } from '@/components/ui/icon'
import { Illustration, ILLUSTRATION_SIZES } from '@/components/ui/illustration'

afterEach(cleanup)

const svgOf = (container: HTMLElement) => container.querySelector('svg')!

/**
 * Caixa (min, max) dos pontos de um `d` de SVG: destinos e pontos de controle
 * de M/L/H/V/C/S/Q/T/A, absolutos ou relativos (no arco, só o destino conta).
 */
function pathBounds(d: string) {
  let x = 0
  let y = 0
  const seen: number[] = []
  for (const [, cmd, body] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const nums = (body.match(/-?\d*\.?\d+/g) ?? []).map(Number)
    const rel = cmd === cmd.toLowerCase()
    const upper = cmd.toUpperCase()
    const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[upper]!
    for (let i = 0; arity > 0 && i + arity <= nums.length; i += arity) {
      const args = nums.slice(i, i + arity)
      let points: number[]
      if (upper === 'H') points = [(rel ? x : 0) + args[0], y]
      else if (upper === 'V') points = [x, (rel ? y : 0) + args[0]]
      else {
        const coords = upper === 'A' ? args.slice(5) : args
        points = coords.map((n, j) => (rel ? (j % 2 === 0 ? x : y) : 0) + n)
      }
      seen.push(...points)
      x = points[points.length - 2]
      y = points[points.length - 1]
    }
  }
  return { min: Math.min(...seen), max: Math.max(...seen) }
}

/** Ícones próprios: `d` de cada `path` e cada `circle` como no protótipo (ou com o ajuste anotado). */
const OWN_ICONS: Record<
  string,
  { paths: string[]; circles?: { cx: number; cy: number; r: number }[] }
> = {
  // "Firmas: taça/vaso"
  goblet: {
    paths: [
      'M6 3h12v3a6 6 0 0 1-12 0V3Z',
      'M12 12v6',
      'M8 21h8',
      'M12 18a3 3 0 0 0-3 3h6a3 3 0 0 0-3-3Z',
    ],
  },
  // "Pingentes: medalha/pendente"
  pendant: {
    paths: [
      'm9 3 3 4 3-4',
      'M12 10.5l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 12.6l2-.3z',
    ],
    circles: [{ cx: 12, cy: 13, r: 6 }],
  },
  // "Pedrarias: gema" (o Lucide 0.563 redesenhou a gema; o protótipo usa a antiga)
  gem: { paths: ['M6 3h12l4 6-10 13L2 9Z', 'M11 3 8 9l4 13 4-13-3-6', 'M2 9h20'] },
  // "Chaveiros: chave" (idem: cabeça da chave antiga)
  key: {
    paths: ['m21 2-9.6 9.6', 'm15.5 7.5 3 3L22 7l-3-3'],
    circles: [{ cx: 7.5, cy: 15.5, r: 5.5 }],
  },
  // "Aromaterapia: gota" (o Lucide 1.x reescreveu o caminho; o desenho é o do protótipo)
  droplet: {
    paths: [
      'M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7Z',
    ],
  },
  // "Naturais: folha" (o Lucide 1.x redesenhou a folha; o protótipo usa a do 0.563)
  leaf: {
    paths: [
      'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z',
      'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12',
    ],
  },
  // "Velas: chama" (chama + corpo da vela)
  candle: {
    paths: [
      'M12 2c1.5 2 3 3.5 3 5.5a3 3 0 0 1-6 0C9 5.5 10.5 4 12 2Z',
      'M8 12h8v9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-9Z',
    ],
  },
  // "Guias: colar de contas", subido 0,2: a última conta (cy 20,6 + r 1,6 = 22,2) passava do respiro
  beads: {
    paths: ['M4 4.8c2 3 4.5 4.5 8 4.5S18 7.8 20 4.8'],
    circles: [
      { cx: 12, cy: 13.8, r: 1.6 },
      { cx: 7.6, cy: 12, r: 1.6 },
      { cx: 16.4, cy: 12, r: 1.6 },
      { cx: 9.6, cy: 17.2, r: 1.6 },
      { cx: 14.4, cy: 17.2, r: 1.6 },
      { cx: 12, cy: 20.4, r: 1.6 },
    ],
  },
  // Cabeçalho (home.html ~L1355-1437): lupa, seta do botão de busca, WhatsApp,
  // Favoritos, conta, carrinho, burger e fechar — desenhos do protótipo.
  search: { paths: ['m20 20-3.5-3.5'], circles: [{ cx: 11, cy: 11, r: 7 }] },
  arrowRight: { paths: ['M5 12h14M13 6l6 6-6 6'] },
  message: { paths: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z'] },
  heart: {
    paths: [
      'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
    ],
  },
  user: { paths: ['M4 21c1.5-4 5-6 8-6s6.5 2 8 6'], circles: [{ cx: 12, cy: 8, r: 4 }] },
  cart: {
    paths: ['M2 3h3l2.7 12h10.6L21 7H6'],
    circles: [
      { cx: 9, cy: 20, r: 1.6 },
      { cx: 17, cy: 20, r: 1.6 },
    ],
  },
  menu: { paths: ['M4 6h16M4 12h16M4 18h16'] },
  close: { paths: ['M18 6 6 18M6 6l12 12'] },
  // botão "Filtrar" da categoria (categoria.html ~L2116)
  filter: { paths: ['M3 6h18M7 12h10M10 18h4'] },
  // Faixa de confiança do rodapé (home.html ~L2528-2531): caminhão, setas de
  // troca e escudo; o balão do WhatsApp é o `message` do cabeçalho.
  truck: {
    paths: [
      'M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2',
      'M15 18h-5',
      'M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14',
    ],
    circles: [
      { cx: 17, cy: 18, r: 2 },
      { cx: 7, cy: 18, r: 2 },
    ],
  },
  refresh: {
    paths: [
      'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8',
      'M3 3v5h5',
      'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16',
      'M16 16h5v5',
    ],
  },
  shieldCheck: {
    paths: [
      'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
      'm9 12 2 2 4-4',
    ],
  },
  // estrela da nota (só nos cartões de exemplo da vitrine, home.html L2096)
  star: { paths: ['M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z'] },
  // lixeira do "Remover" da linha do carrinho (carrinho.html ~L1930)
  trash: {
    paths: [
      'M3 6h18',
      'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
      'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    ],
  },
  // bússola do cartão "Para iniciantes" (Compre por finalidade, home.html ~L2277)
  compass: {
    paths: ['m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z'],
    circles: [{ cx: 12, cy: 12, r: 10 }],
  },
  // alfinete de mapa do "Calcular entrega" e do CEP calculado (carrinho.html ~L1474)
  mapPin: {
    paths: ['M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z'],
    circles: [{ cx: 12, cy: 10, r: 3 }],
  },
  // raio do SEDEX nas opções de entrega (carrinho.html ICON_SEDEX, ~L2001)
  bolt: { paths: ['M13 2 3 14h7l-1 8 10-12h-7l1-8Z'] },
}

describe('Icon: componente único de ícone', () => {
  test('quatro tamanhos: 16, 20, 24 e 32 px (atributo e classe batem)', () => {
    // xl: o desenho do disco de categoria (34 px no protótipo, 28 no celular)
    expect(ICON_SIZES).toEqual({ sm: 16, md: 20, lg: 24, xl: 32 })
    for (const [size, px] of Object.entries(ICON_SIZES)) {
      const { container } = render(<Icon name="check" size={size as keyof typeof ICON_SIZES} />)
      const svg = svgOf(container)
      expect(svg.getAttribute('width')).toBe(String(px))
      expect(svg.getAttribute('height')).toBe(String(px))
      expect(svg.getAttribute('class')).toContain(`size-${px / 4}`)
      cleanup()
    }
  })

  test('uma espessura de traço só: 1,5 px na tela em qualquer tamanho', () => {
    expect(ICON_STROKE_PX).toBe(1.5)
    for (const px of Object.values(ICON_SIZES)) {
      const size = Object.keys(ICON_SIZES).find(
        (k) => ICON_SIZES[k as keyof typeof ICON_SIZES] === px,
      ) as keyof typeof ICON_SIZES
      const { container } = render(<Icon name="check" size={size} />)
      // viewBox 24: traço no desenho × (tamanho / 24) = traço na tela
      const stroke = Number(svgOf(container).getAttribute('stroke-width'))
      expect((stroke * px) / 24).toBeCloseTo(ICON_STROKE_PX, 5)
      cleanup()
    }
  })

  test('decorativo por padrão: oculto do leitor de tela', () => {
    const { container } = render(<Icon name="alert" />)
    expect(svgOf(container).getAttribute('aria-hidden')).toBe('true')
  })

  test('com rótulo, vira imagem com nome em PT-BR', () => {
    const { getByRole } = render(<Icon name="close" label="Fechar" />)
    expect(getByRole('img', { name: 'Fechar' }).tagName.toLowerCase()).toBe('svg')
  })

  test('heptagrama próprio no mesmo estilo: grade 24, traço e pontas do Lucide', () => {
    const { container } = render(<Icon name="heptagram" size="lg" />)
    const svg = svgOf(container)
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.getAttribute('stroke-linejoin')).toBe('round')
    expect(svg.getAttribute('fill')).toBe('none')
    // {7/3}: 7 pontas, dentro da área útil do Lucide (2 px de respiro)
    const d = svg.querySelector('path')!.getAttribute('d')!
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(nums.length).toBe(14)
    for (const n of nums) {
      expect(n).toBeGreaterThanOrEqual(2)
      expect(n).toBeLessThanOrEqual(22)
    }
  })

  describe('ícones próprios: desenho do protótipo, no estilo do Lucide, dentro do respiro de 2 px', () => {
    for (const [name, { paths, circles = [] }] of Object.entries(OWN_ICONS)) {
      test(name, () => {
        const { container } = render(<Icon name={name as IconName} size="lg" />)
        const svg = svgOf(container)
        expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
        expect(svg.getAttribute('stroke-linecap')).toBe('round')
        expect(svg.getAttribute('stroke-linejoin')).toBe('round')
        expect(svg.getAttribute('fill')).toBe('none')
        expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(paths)
        expect(
          [...svg.querySelectorAll('circle')].map((c) => ({
            cx: Number(c.getAttribute('cx')),
            cy: Number(c.getAttribute('cy')),
            r: Number(c.getAttribute('r')),
          })),
        ).toEqual(circles)
        for (const d of paths) {
          const { min, max } = pathBounds(d)
          expect(min, d).toBeGreaterThanOrEqual(2)
          expect(max, d).toBeLessThanOrEqual(22)
        }
        for (const { cx, cy, r } of circles) {
          expect(Math.min(cx - r, cy - r)).toBeGreaterThanOrEqual(2)
          expect(Math.max(cx + r, cy + r)).toBeLessThanOrEqual(22)
        }
      })
    }
  })

  test('estrela da nota preenchida, como o protótipo (fill="currentColor", home.html L2096)', () => {
    const { container } = render(<Icon name="star" />)
    expect(svgOf(container).querySelector('path')!.getAttribute('fill')).toBe('currentColor')
  })

  test('todo ícone do catálogo desenha', () => {
    for (const name of ICON_NAMES) {
      const { container } = render(<Icon name={name} />)
      expect(svgOf(container).children.length, name).toBeGreaterThan(0)
      cleanup()
    }
  })
})

/**
 * Ilustração decorativa ≠ ícone (docs/04-frontend/design-system.md, Ícones): o mesmo desenho do
 * catálogo, nos tamanhos grandes do protótipo (desenho provisório e marca-d'água),
 * sempre fora do leitor de tela e com o traço do protótipo em cada tamanho.
 */
describe('Illustration: ilustração decorativa, grande, sempre oculta', () => {
  test('quatro tamanhos do protótipo: cartão 56, painel 110, marca-d’água 220 e fundo 520 px', () => {
    expect(
      Object.fromEntries(Object.entries(ILLUSTRATION_SIZES).map(([k, v]) => [k, v.px])),
    ).toEqual({ card: 56, panel: 110, watermark: 220, backdrop: 520 })
    for (const [size, { px }] of Object.entries(ILLUSTRATION_SIZES)) {
      const { container } = render(
        <Illustration name="heptagram" size={size as keyof typeof ILLUSTRATION_SIZES} />,
      )
      const svg = svgOf(container)
      expect(svg.getAttribute('width')).toBe(String(px))
      expect(svg.getAttribute('height')).toBe(String(px))
      expect(svg.getAttribute('class')).toContain(`size-${px / 4}`)
      expect(svg.getAttribute('data-slot')).toBe('illustration')
      cleanup()
    }
  })

  test('traço do protótipo por tamanho (no desenho de 24): cartão 1.3, painel 1.1, marca-d’água 0.6, fundo 0.45', () => {
    for (const [size, { strokeWidth }] of Object.entries(ILLUSTRATION_SIZES)) {
      const { container } = render(
        <Illustration name="candle" size={size as keyof typeof ILLUSTRATION_SIZES} />,
      )
      expect(Number(svgOf(container).getAttribute('stroke-width')), size).toBe(strokeWidth)
      cleanup()
    }
    expect(ILLUSTRATION_SIZES.card.strokeWidth).toBe(1.3)
    expect(ILLUSTRATION_SIZES.panel.strokeWidth).toBe(1.1)
    expect(ILLUSTRATION_SIZES.watermark.strokeWidth).toBe(0.6)
    expect(ILLUSTRATION_SIZES.backdrop.strokeWidth).toBe(0.45)
  })

  test('sempre decorativa: oculta do leitor de tela, sem rótulo possível', () => {
    const { container } = render(<Illustration name="beads" size="panel" className="opacity-12" />)
    const svg = svgOf(container)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.getAttribute('role')).toBeNull()
    expect(svg.getAttribute('class')).toContain('opacity-12')
  })

  test('mesmo desenho do catálogo de ícones (grade 24, pontas redondas)', () => {
    const { container: icon } = render(<Icon name="compass" size="lg" />)
    const { container: art } = render(<Illustration name="compass" size="card" />)
    const paths = (c: HTMLElement) =>
      [...svgOf(c).querySelectorAll('path, circle')].map((el) => el.outerHTML)
    expect(paths(art)).toEqual(paths(icon))
    expect(svgOf(art).getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svgOf(art).getAttribute('stroke-linecap')).toBe('round')
  })
})
