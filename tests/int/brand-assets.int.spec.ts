import { readFileSync } from 'node:fs'

import sharp from 'sharp'
import { describe, expect, test } from 'vitest'

import { brand } from '@/lib/brand'
import { LOGO_PATH } from '@/components/brand/LogoMark'

import { buildBrandAssets, heptagramPath, xml } from '../../scripts/brand/generate.ts'
import { readRepoColorTokens } from '../../scripts/contrast/tokens.ts'
import { contrastRatio } from '../../scripts/contrast/wcag.ts'

/**
 * Logo e favicon saem de `pnpm brand` (scripts/brand/generate.ts), a partir de
 * src/lib/brand.ts e dos tokens. Trocou o nome ou um token → rodar de novo.
 */
const tokens = readRepoColorTokens()
const read = (path: string) => readFileSync(path, 'utf8')

describe('geração da marca', () => {
  test('nome e slogan entram no SVG escapados: "&" ou "<" no nome não quebram o logo', () => {
    expect(xml('Loja & Cia <7>')).toBe('Loja &amp; Cia &lt;7&gt;')
    expect(xml('"aspas"')).toBe('&quot;aspas&quot;')
  })

  test('o heptagrama {7/3} sai da geometria (raio 13 no viewBox 32 = o símbolo atual)', () => {
    expect(heptagramPath(16, 16, 13)).toBe(LOGO_PATH)
  })

  test('arquivos de texto no repo estão em dia com brand.ts e os tokens', async () => {
    const assets = await buildBrandAssets()
    for (const [path, content] of Object.entries(assets.text)) {
      expect(read(path), `${path} desatualizado: rodar pnpm brand`).toBe(content)
    }
  })
})

describe('logo (SVG fixo, texto em contorno)', () => {
  const light = read('public/brand/logo-claro.svg')
  const dark = read('public/brand/logo-escuro.svg')

  test.each([
    ['claro', light],
    ['escuro', dark],
  ])('versão %s não depende de fonte e tem o nome da loja como nome acessível', (_, svg) => {
    expect(svg).not.toMatch(/<text|font-family|@font-face/)
    expect(svg).toContain(`role="img"`)
    expect(svg).toContain(`aria-label="${brand.name}"`)
    expect(svg).toContain(`<title>${brand.name}</title>`)
  })

  test('cores vêm dos tokens: dourado só no símbolo, no destaque e no slogan', () => {
    const fills = (svg: string) =>
      [...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]{6})"/g)].map((m) => m[1])
    expect(new Set(fills(light))).toEqual(
      new Set([tokens.get('destaque-texto'), tokens.get('texto-primario')]),
    )
    expect(new Set(fills(dark))).toEqual(
      new Set([
        tokens.get('destaque-marca'),
        tokens.get('texto-inverso'),
        tokens.get('destaque-texto-inverso'),
      ]),
    )
  })

  test('slogan da versão clara é texto legível: dourado de texto com AA (≥ 4,5:1)', () => {
    const tagline = [...light.matchAll(/<path d="[^"]+" fill="(#[0-9a-f]{6})"\/>/g)].at(-1)?.[1]
    expect(tagline).toBe(tokens.get('destaque-texto'))
    for (const bg of ['superficie-base', 'superficie-cartao']) {
      expect(contrastRatio(tagline!, tokens.get(bg)!), bg).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('só o símbolo: heptagrama em currentColor, sem texto', () => {
    const mark = read('public/brand/simbolo.svg')
    expect(mark).toContain(`d="${LOGO_PATH}"`)
    expect(mark).toContain('stroke="currentColor"')
    expect(mark).not.toMatch(/fill="#/)
  })
})

describe('favicon (visível em aba clara e escura, sem depender de tema)', () => {
  const icon = read('public/icon.svg')

  test('quadrado arredondado marrom com o heptagrama dourado, sem media query', () => {
    expect(icon).toMatch(
      new RegExp(`<rect[^>]*rx="[\\d.]+"[^>]*fill="${tokens.get('superficie-inversa-elevada')}"`),
    )
    expect(icon).toContain(`stroke="${tokens.get('destaque-marca')}"`)
    expect(icon).not.toMatch(/prefers-color-scheme|@media/)
  })

  test('favicon.ico traz 16, 32 e 48 px', () => {
    const ico = readFileSync('public/favicon.ico')
    expect(ico.readUInt16LE(2)).toBe(1) // tipo ícone
    const count = ico.readUInt16LE(4)
    const sizes = Array.from({ length: count }, (_, i) => ico[6 + i * 16] || 256)
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48])
  })

  test('apple-icon.png tem 180 px e é opaco (o iOS arredonda os cantos sozinho)', async () => {
    const meta = await sharp('public/apple-icon.png').metadata()
    expect([meta.width, meta.height]).toEqual([180, 180])
    const { channels } = await sharp('public/apple-icon.png').stats()
    const alpha = channels[3]
    expect(alpha === undefined || alpha.min === 255).toBe(true)
  })
})
