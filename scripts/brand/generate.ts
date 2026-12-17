import { readFileSync, writeFileSync } from 'node:fs'

import * as fontkit from 'fontkit'
import pngToIco from 'png-to-ico'
import sharp from 'sharp'

import { brand } from '../../src/lib/brand.ts'
import { readRepoColorTokens } from '../contrast/tokens.ts'

/**
 * `pnpm brand`: gera logo e favicon a partir de src/lib/brand.ts e dos tokens.
 * Trocou o nome, o slogan ou uma cor da marca → rodar de novo.
 *
 * Logo no estilo do `.logo` de docs/prototypes/home.html, com o texto em
 * contorno (as fontes são OFL, que permite): o arquivo não depende de fonte
 * instalada nem carregada. As fontes ficam em scripts/brand/fonts/ e nunca
 * vão para o site.
 */

// Caminho a partir da raiz do repo (o script roda por `pnpm brand`).
// `create` (dos bytes): os tipos do fontkit 3 só têm o `openSync` na condição `node`.
const font = (file: string) =>
  fontkit.create(readFileSync(`scripts/brand/fonts/${file}`)) as fontkit.Font

/** Medidas do protótipo (px), de `.logo` em home.html. */
const WORD = { size: 21, tracking: 0.18, lineHeight: 1.1 }
const ACCENT = { scale: 1.15, marginRight: 1 }
const TAGLINE = { size: 9.5, tracking: 0.32 }
const MARK = { size: 34, gap: 10 }

/** Texto da marca dentro de SVG: `&`, `<`, `>` e aspas escapados (o nome vai mudar). */
export const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const round = (n: number) => {
  const r = Math.round(n * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}

/** Heptagrama {7/3} (as sete linhas da Umbanda): 7 pontas, ligando de 3 em 3. */
export function heptagramPath(cx: number, cy: number, r: number): string {
  const points = Array.from({ length: 7 }, (_, i) => {
    const angle = ((i * 3) % 7) * ((2 * Math.PI) / 7)
    return `${round(cx + r * Math.sin(angle))} ${round(cy - r * Math.cos(angle))}`
  })
  return `M${points.join(' ')}Z`
}

type Command = { command: string; args: number[] }

/** Desenha um texto como contorno: baseline em `y`, retorna o `d` e a largura visual. */
function outline(
  face: fontkit.Font,
  text: string,
  x: number,
  y: number,
  size: number,
  trackingPx: number,
): { d: string; width: number } {
  const scale = size / face.unitsPerEm
  const run = face.layout(text)
  let pen = x
  const parts: string[] = []
  run.glyphs.forEach((glyph, i) => {
    const pos = run.positions[i]!
    const gx = pen + pos.xOffset * scale
    const gy = y - pos.yOffset * scale
    for (const { command, args } of glyph.path.commands as Command[]) {
      const pt = (j: number) =>
        `${round(gx + args[j]! * scale)} ${round(gy - args[j + 1]! * scale)}`
      if (command === 'moveTo') parts.push(`M${pt(0)}`)
      else if (command === 'lineTo') parts.push(`L${pt(0)}`)
      else if (command === 'quadraticCurveTo') parts.push(`Q${pt(0)} ${pt(2)}`)
      else if (command === 'bezierCurveTo') parts.push(`C${pt(0)} ${pt(2)} ${pt(4)}`)
      else if (command === 'closePath') parts.push('Z')
    }
    pen += pos.xAdvance * scale + (i < run.glyphs.length - 1 ? trackingPx : 0)
  })
  return { d: parts.join(''), width: pen - x }
}

/** Geometria do logo (px). Cores ficam por conta de quem desenha. */
export function logoGeometry() {
  const lora = font('Lora-SemiBold.woff2')
  const loraItalic = font('Lora-SemiBoldItalic.woff2')
  const inter = font('Inter-Medium.woff2')

  // Linhas como no CSS (line-height 1.1, meia-entrelinha em volta de ascent+descent).
  const box = (face: fontkit.Font, size: number) => {
    const ascent = (face.ascent / face.unitsPerEm) * size
    const descent = (-face.descent / face.unitsPerEm) * size
    const halfLeading = (size * WORD.lineHeight - (ascent + descent)) / 2
    return { above: ascent + halfLeading, below: descent + halfLeading }
  }
  const accentSize = WORD.size * ACCENT.scale
  const accentText = brand.shortName.startsWith(brand.wordmarkAccent) ? brand.wordmarkAccent : ''
  const restText = brand.shortName.slice(accentText.length).toUpperCase()
  const strut = box(lora, WORD.size)
  const accentBox = box(loraItalic, accentSize)
  const lineAbove = Math.max(strut.above, accentText ? accentBox.above : 0)
  const lineBelow = Math.max(strut.below, accentText ? accentBox.below : 0)
  const tag = box(inter, TAGLINE.size)

  const textX = MARK.size + MARK.gap
  const wordBaseline = lineAbove
  const tagBaseline = lineAbove + lineBelow + tag.above
  const height = lineAbove + lineBelow + tag.above + tag.below

  // letter-spacing do CSS é herdado em px: o do nome vale também para o destaque.
  const trackingPx = WORD.size * WORD.tracking
  const accent = accentText
    ? outline(loraItalic, accentText, textX, wordBaseline, accentSize, trackingPx)
    : { d: '', width: 0 }
  const restX = accentText ? textX + accent.width + trackingPx + ACCENT.marginRight : textX
  const rest = outline(lora, restText, restX, wordBaseline, WORD.size, trackingPx)
  const tagline = outline(
    inter,
    brand.tagline.toUpperCase(),
    textX,
    tagBaseline,
    TAGLINE.size,
    TAGLINE.size * TAGLINE.tracking,
  )

  const width = Math.max(restX + rest.width, textX + tagline.width)
  const markD = heptagramPath(16, 16, 13)
  const markTransform = (boxHeight: number) =>
    `translate(0 ${round((boxHeight - MARK.size) / 2)}) scale(${MARK.size / 32})`

  // Sem slogan (celular: `.logo .word small { display: none }` em home.html):
  // só símbolo + nome, com o nome centrado na altura do símbolo.
  const compactHeight = Math.max(MARK.size, lineAbove + lineBelow)
  const compactBaseline = (compactHeight - (lineAbove + lineBelow)) / 2 + lineAbove
  const compactAccent = accentText
    ? outline(loraItalic, accentText, textX, compactBaseline, accentSize, trackingPx)
    : { d: '', width: 0 }
  const compactRest = outline(lora, restText, restX, compactBaseline, WORD.size, trackingPx)
  const compactWidth = restX + compactRest.width

  return {
    viewBox: `0 0 ${round(width)} ${round(height)}`,
    width: Number(round(width)),
    height: Number(round(height)),
    mark: { d: markD, transform: markTransform(height) },
    accent: accent.d,
    name: rest.d,
    tagline: tagline.d,
    compact: {
      viewBox: `0 0 ${round(compactWidth)} ${round(compactHeight)}`,
      width: Number(round(compactWidth)),
      height: Number(round(compactHeight)),
      mark: { d: markD, transform: markTransform(compactHeight) },
      accent: compactAccent.d,
      name: compactRest.d,
    },
  }
}

type Palette = { mark: string; accent: string; name: string; tagline: string }

function logoSvg(geometry: ReturnType<typeof logoGeometry>, colors: Palette, note: string): string {
  const { viewBox, width, height, mark, accent, name, tagline } = geometry
  return `<!-- Gerado por scripts/brand/generate.ts (pnpm brand). ${note} -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" role="img" aria-label="${xml(brand.name)}">
  <title>${xml(brand.name)}</title>
  <path transform="${mark.transform}" d="${mark.d}" fill="none" stroke="${colors.mark}" stroke-width="1.5" stroke-linejoin="round"/>
${accent ? `  <path d="${accent}" fill="${colors.accent}"/>\n` : ''}  <path d="${name}" fill="${colors.name}"/>
  <path d="${tagline}" fill="${colors.tagline}"/>
</svg>
`
}

/** Favicon: quadrado marrom com o heptagrama dourado, legível em aba clara e escura. */
function iconSvg(colors: { tile: string; star: string }, size: 'small' | 'large'): string {
  // Em 16 px o traço do logo (1,5) some; o grosso (2,25) só serve para tamanho pequeno.
  const stroke = size === 'small' ? 2.25 : 1.5
  return `<!-- Gerado por scripts/brand/generate.ts (pnpm brand). Quadrado superficie-inversa-elevada + heptagrama destaque-marca:
     o quadrado separa o símbolo de aba clara e de aba escura, sem depender de tema. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <title>${xml(brand.name)}</title>
  <rect width="32" height="32"${size === 'small' ? ' rx="7"' : ''} fill="${colors.tile}"/>
  <path d="${heptagramPath(16, 16, 11)}" fill="none" stroke="${colors.star}" stroke-width="${stroke}" stroke-linejoin="round"/>
</svg>
`
}

export async function buildBrandAssets() {
  const tokens = readRepoColorTokens()
  const color = (name: string) => {
    const value = tokens.get(name)
    if (!value) throw new Error(`token --color-${name} não existe em tokens.css`)
    return value
  }
  const geometry = logoGeometry()
  const tile = { tile: color('superficie-inversa-elevada'), star: color('destaque-marca') }
  const icon = iconSvg(tile, 'small')
  // apple-icon: quadrado cheio, o iOS arredonda os cantos sozinho.
  const apple = iconSvg(tile, 'large')

  const text: Record<string, string> = {
    'public/brand/logo-claro.svg': logoSvg(
      geometry,
      {
        mark: color('destaque-texto'),
        accent: color('destaque-texto'),
        name: color('texto-primario'),
        tagline: color('destaque-texto'),
      },
      'Fundo claro: dourado de texto (destaque-texto) + texto-primario.',
    ),
    'public/brand/logo-escuro.svg': logoSvg(
      geometry,
      {
        mark: color('destaque-marca'),
        accent: color('destaque-marca'),
        name: color('texto-inverso'),
        tagline: color('destaque-texto-inverso'),
      },
      'Fundo escuro: como o cabeçalho do protótipo.',
    ),
    'public/brand/simbolo.svg': `<!-- Gerado por scripts/brand/generate.ts (pnpm brand). Só o símbolo; a cor vem de quem usa (currentColor). -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
  <title>${xml(brand.name)}</title>
  <path d="${geometry.mark.d}"/>
</svg>
`,
    'public/icon.svg': icon,
    // themeColor do viewport: metadado fora do CSS, então o valor vem do token aqui.
    'src/app/(app)/themeColor.generated.ts': `// Gerado por scripts/brand/generate.ts (pnpm brand). Não editar à mão.
/** Token superficie-base (tokens.css), para o themeColor do viewport. */
export const THEME_COLOR = '${color('superficie-base')}'
`,
    'src/components/brand/logoGeometry.generated.ts': `// Gerado por scripts/brand/generate.ts (pnpm brand). Não editar à mão.
export const LOGO_GEOMETRY = ${JSON.stringify(geometry, null, 2)} as const
`,
  }

  const png = (svg: string, size: number) =>
    sharp(Buffer.from(svg), { density: (72 * size) / 32 })
      .resize(size, size)
      .png()
      .toBuffer()
  const binary: Record<string, () => Promise<Buffer>> = {
    'public/favicon.ico': async () =>
      pngToIco(await Promise.all([48, 32, 16].map((s) => png(icon, s)))),
    'public/apple-icon.png': async () =>
      sharp(await png(apple, 180))
        .flatten({ background: tile.tile })
        .png()
        .toBuffer(),
  }
  return { text, binary }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { text, binary } = await buildBrandAssets()
  for (const [path, content] of Object.entries(text)) writeFileSync(path, content)
  for (const [path, make] of Object.entries(binary)) writeFileSync(path, await make())
  console.log(`marca gerada: ${[...Object.keys(text), ...Object.keys(binary)].join(', ')}`)
}
