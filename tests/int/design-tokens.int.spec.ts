import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { readRepoColorTokens } from '../../scripts/contrast/tokens.ts'
import { contrastRatio } from '../../scripts/contrast/wcag.ts'

/** Regras de enxugamento dos tokens (docs/04-frontend/design-system.md, seção Tokens). */
const css = readFileSync('src/app/(app)/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const colors = readRepoColorTokens()
const solid = [...colors].filter(([, v]) => v.startsWith('#'))

function themeTokens(namespace: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of css.matchAll(new RegExp(`--${namespace}-([a-z0-9-]+)\\s*:\\s*([^;]+);`, 'g'))) {
    out.set(m[1]!, m[2]!.trim())
  }
  return out
}

/** hex → CIELAB (D65), para medir a diferença percebida entre duas cores. */
function lab(hex: string): [number, number, number] {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const [r, g, b] = c
  const xyz = [
    (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047,
    r * 0.2126 + g * 0.7152 + b * 0.0722,
    (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883,
  ].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)) as [number, number, number]
  return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])]
}
const deltaE = (a: string, b: string) => {
  const [l1, a1, b1] = lab(a)
  const [l2, a2, b2] = lab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}
const chroma = (hex: string) => Math.hypot(lab(hex)[1], lab(hex)[2])

describe('tokens enxutos', () => {
  test('no máximo 4 raios; controle (botão, campo, chip de opção) com 10 px', () => {
    const radii = themeTokens('radius')
    expect(radii.size).toBeLessThanOrEqual(4)
    expect(radii.get('controle')).toBe('0.625rem')
  })

  test('nenhuma cor quase igual a outra (ΔE < 3): ou é o mesmo valor, ou é diferente de verdade', () => {
    const near: string[] = []
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        const [na, va] = solid[i]!
        const [nb, vb] = solid[j]!
        const d = deltaE(va, vb)
        if (d > 0 && d < 3) near.push(`${na} ~ ${nb} (ΔE ${d.toFixed(1)})`)
      }
    }
    expect(near).toEqual([])
  })

  test('nome de token não é de uma página só (funil, cabeçalho, miniatura, selo)', () => {
    // Exceção com motivo: alturas do cabeçalho reservam o espaço (sem salto de
    // layout) e alimentam o scroll-padding (WCAG 2.4.11).
    const allowed = new Set(['spacing-altura-cabecalho', 'spacing-altura-cabecalho-movel'])
    const names = [...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => m[1]!)
    const pageOnly = names.filter(
      (n) => /funil|cabecalho|miniatura|selo-quantidade/.test(n) && !allowed.has(n),
    )
    expect(pageOnly).toEqual([])
  })
})

describe('papéis de cor', () => {
  test('texto desabilitado é cinza neutro; o secundário é marrom (mesmo nível de contraste, outra cor)', () => {
    const disabled = colors.get('texto-desabilitado')!
    const secondary = colors.get('texto-secundario')!
    expect(chroma(disabled)).toBeLessThan(5)
    expect(chroma(secondary)).toBeGreaterThan(10)
    expect(deltaE(disabled, secondary)).toBeGreaterThan(8)
  })

  test('borda funcional é suave: entre 3:1 e 4,5:1 sobre o fundo da página', () => {
    const ratio = contrastRatio(colors.get('borda-enfase')!, colors.get('superficie-base')!)
    expect(ratio).toBeGreaterThanOrEqual(3)
    expect(ratio).toBeLessThan(4.5)
  })
})

describe('espaços e larguras (docs/04-frontend/design-system.md, Tokens 7; breakpoints em layout.md, Layout 1)', () => {
  test('espaço entre seções: 48 px, o mais usado nos protótipos', () => {
    expect(themeTokens('spacing').get('secao')).toBe('3rem')
  })

  test('larguras: loja 1240, tarefa 1080, leitura 42rem (produto.html) e resumo 340', () => {
    const containers = themeTokens('container')
    expect(containers.get('loja')).toBe('77.5rem')
    expect(containers.get('estreito')).toBe('67.5rem')
    expect(containers.get('leitura')).toBe('42rem')
    expect(themeTokens('spacing').get('coluna-resumo')).toBe('21.25rem')
  })

  test('texto de leitura: entrelinha 1,7 (a .desc de produto.html), a do texto do painel', () => {
    expect(themeTokens('leading').get('leitura')).toBe('1.7')
    const globals = readFileSync('src/app/(app)/globals.css', 'utf8')
    const panelText = globals.slice(globals.indexOf('@utility texto-painel'))
    expect(panelText.slice(0, panelText.indexOf('&'))).toContain(
      'line-height: var(--leading-leitura);',
    )
  })

  test('breakpoints: só os padrões do Tailwind (nenhum --breakpoint-* em tokens.css nem globals.css)', () => {
    const globals = readFileSync('src/app/(app)/globals.css', 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    expect([...themeTokens('breakpoint').keys()]).toEqual([])
    expect(globals.match(/--breakpoint-[a-z0-9-]+\s*:[^;]+/g) ?? []).toEqual([])
  })
})
