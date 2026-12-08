import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { filesUnder, GUARDED } from '../helpers/guarded'

/**
 * Breakpoints só os padrões do Tailwind (docs/04-frontend/layout.md, Layout). Os protótipos
 * usavam 640, 720, 900 e 960 px; viraram sm, md e lg. Valor solto reprova.
 */
const TAILWIND_PX = [640, 768, 1024, 1280, 1536]

const RULES: [string, RegExp][] = [
  // min-[900px]:, max-[720px]:, min-[56rem]:…
  ['variante de largura arbitrária', /(?<![\w-])(?:min|max)-\[[^\]]+\]:/],
  ['container query arbitrária', /@(?:min|max)?-?\[[^\]]+\]/],
  // breakpoint em JS: a largura da tela é coisa do CSS (variantes do Tailwind)
  ['largura da tela em JS', /\b(?:inner|outer)Width\b/],
]
/**
 * `(min-width: 900px)`, `(width >= 900px)`, `(720px < width <= 900px)`: pega o
 * número de cada lado de `width` (um intervalo tem dois).
 */
const WIDTH_PX =
  /(?:(?:min-|max-)?width\s*(?:[<>]=?|:)\s*([\d.]+)(px|rem|em)|([\d.]+)(px|rem|em)\s*[<>]=?\s*(?=width))/g

function violations(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    for (const [name, re] of RULES) if (re.test(line)) out.push(`${name}: ${line.trim()}`)
    for (const m of line.matchAll(WIDTH_PX)) {
      const [value, unit] = m[1] !== undefined ? [m[1], m[2]] : [m[3], m[4]]
      const px = Number(value) * (unit === 'px' ? 1 : 16)
      // max-width: 767.98px etc. é o "abaixo de md"; aceita o par exato.
      const ok = TAILWIND_PX.some((bp) => px === bp || Math.abs(px - (bp - 0.02)) < 0.01)
      if (!ok) out.push(`media fora do Tailwind (${m[0]}): ${line.trim()}`)
    }
  }
  return out
}

describe('o guarda de breakpoints reconhece', () => {
  test.each([
    'className="min-[900px]:grid-cols-2"',
    'className="max-[720px]:hidden"',
    '@media (max-width: 900px) {',
    '@media (min-width: 60rem) {',
    '@media (width >= 900px) {',
    '@media (720px < width <= 900px) {',
    '@media (768px <= width < 900px) {',
    'className="@[900px]:grid-cols-2"',
    'if (window.innerWidth > 768) {',
    "window.matchMedia('(min-width: 900px)')",
  ])('valor solto em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="md:grid-cols-3 lg:grid-cols-4"',
    '@media (min-width: 768px) {',
    '@media (min-width: 64rem) {',
    'className="max-w-loja min-w-0"',
    '@media (width >= 768px) {',
    "window.matchMedia('(prefers-reduced-motion: reduce)')",
  ])('padrão em %s', (line) => {
    expect(violations(line)).toEqual([])
  })
})

describe('nenhum breakpoint solto nos arquivos base', () => {
  const files = [...GUARDED.flatMap(filesUnder), 'src/app/(app)/tokens.css']
  test.each(files)('%s', (file) => {
    expect(violations(readFileSync(file, 'utf8'))).toEqual([])
  })
})
