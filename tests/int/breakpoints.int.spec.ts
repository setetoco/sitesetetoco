import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { filesUnder, GUARDED } from '../helpers/guarded'

/**
 * Breakpoints só os padrões do Tailwind (docs/design.md, Layout). Os protótipos
 * usavam 640, 720, 900 e 960 px; viraram sm, md e lg. Valor solto reprova.
 */
const TAILWIND_PX = [640, 768, 1024, 1280, 1536]

const RULES: [string, RegExp][] = [
  // min-[900px]:, max-[720px]:, min-[56rem]:…
  ['variante de largura arbitrária', /(?<![\w-])(?:min|max)-\[[^\]]+\]:/],
  ['container query arbitrária', /@(?:min|max)-\[[^\]]+\]/],
]

function violations(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    for (const [name, re] of RULES) if (re.test(line)) out.push(`${name}: ${line.trim()}`)
    for (const m of line.matchAll(/\((?:min|max)-width:\s*([\d.]+)(px|rem|em)\)/g)) {
      const px = Number(m[1]) * (m[2] === 'px' ? 1 : 16)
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
  ])('valor solto em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="md:grid-cols-3 lg:grid-cols-4"',
    '@media (min-width: 768px) {',
    '@media (min-width: 64rem) {',
    'className="max-w-loja min-w-0"',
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
