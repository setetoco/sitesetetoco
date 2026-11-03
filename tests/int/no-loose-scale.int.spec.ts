import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { TOKEN_SCALES } from '../../src/utilities/tokenScales'
import { filesUnder, GUARDED } from '../helpers/guarded'

/**
 * Raio, sombra e tipografia só por token (docs/design.md, Tokens). Valores
 * literais só em `src/app/(app)/tokens.css`. Pastas vigiadas: tests/helpers/guarded.ts.
 * Exceção: `token-ok: <motivo>` na própria linha.
 */

// escala de tamanho de texto dos tokens (tokens.css: xs…3xl + mini)
const TEXT_SIZES = new Set<string>(['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', ...TOKEN_SCALES.text])
const RADII = new Set<string>([...TOKEN_SCALES.radius, 'full', 'none'])
const LEADING = new Set<string>(TOKEN_SCALES.leading)
const TRACKING = new Set<string>(TOKEN_SCALES.tracking)
const ROUNDED = /^rounded(?:-(?:t|r|b|l|s|e|tl|tr|bl|br|ss|se|es|ee))?(?:-(.+))?$/

/** Regra por classe; a variante (`md:`, `hover:`) já foi tirada. */
const CLASS_RULES: [string, (c: string) => boolean][] = [
  [
    'raio fora dos tokens',
    (c) => {
      const m = ROUNDED.exec(c)
      return !!m && (!m[1] || !RADII.has(m[1]))
    },
  ],
  [
    'sombra fora dos tokens',
    (c) => /^(?:drop-|inset-)?shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|inner|\[.*))?$/.test(c),
  ],
  [
    'tamanho de texto fora dos tokens',
    (c) => {
      const v = /^text-(.+)$/.exec(c)?.[1]
      return !!v && ((/^\d?xl$/.test(v) && !TEXT_SIZES.has(v)) || /^\[[\d.]+(?:px|rem|em)\]$/.test(v))
    },
  ],
  [
    'peso fora dos tokens',
    (c) =>
      /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[.*\])$/.test(c),
  ],
  ['altura de linha fora dos tokens', (c) => c.startsWith('leading-') && !LEADING.has(c.slice(8))],
  [
    'espaçamento de letra fora dos tokens',
    (c) => c.startsWith('tracking-') && !TRACKING.has(c.slice(9)),
  ],
]

// CSS (`font-size: 4rem`) e estilo inline (`style={{ fontSize: 14 }}`)
const CSS_RULES: [string, RegExp][] = [
  ['raio literal no CSS', /border-?[Rr]adius\s*:\s*['"]?[\d.]/],
  ['sombra literal no CSS', /box-?[Ss]hadow\s*:(?!\s*['"]?(?:none|var\())\s*['"]?[^;\s'"]/],
  ['tamanho de texto literal no CSS', /font-?[Ss]ize\s*:\s*['"]?[\d.]/],
  ['peso literal no CSS', /font-?[Ww]eight\s*:\s*['"]?(?:\d|bold|bolder|lighter|normal)/],
  ['altura de linha literal no CSS', /line-?[Hh]eight\s*:\s*['"]?[\d.]/],
]

/** Classes da linha, sem variante: `md:hover:rounded-lg` → `rounded-lg`. */
const classesOf = (line: string) =>
  line
    .split(/[\s"'`{}(),]+/)
    .filter(Boolean)
    .map((token) => token.slice(token.lastIndexOf(':') + 1))

const withoutComments = (line: string) =>
  line.replace(/\/\*.*?\*\//g, ' ').replace(/(^|\s)\/\/\s.*$/, '$1')

function violations(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => !/token-ok:\s*\S+\s+\S+/.test(line))
    .map(withoutComments)
    .flatMap((line) => [
      ...CSS_RULES.filter(([, re]) => re.test(line)).map(([name]) => `${name}: ${line.trim()}`),
      ...classesOf(line).flatMap((c) =>
        CLASS_RULES.filter(([, bad]) => bad(c)).map(([name]) => `${name}: ${c}`),
      ),
    ])
}

describe('o guarda de escala reconhece', () => {
  test.each([
    'className="rounded-md"',
    'className="md:rounded-xl"',
    'className="rounded-t-lg"',
    'className="rounded p-2"',
    'className="rounded-[0.8rem]"',
    'border-radius: 6px;',
    'className="shadow-md"',
    'className="hover:shadow-xs"',
    'className="shadow p-2"',
    'className="shadow-[0_1px_2px]"',
    'box-shadow: 0 1px 2px black;',
    'className="text-4xl"',
    'className="text-[13px]"',
    'font-size: 4rem;',
    'className="font-semibold"',
    'className="font-medium leading-none"',
    'className="leading-tight"',
    'className="leading-6"',
    'className="tracking-widest"',
    'font-weight: 600;',
    'line-height: 1.4;',
    'style={{ fontSize: 14 }}',
    "style={{ borderRadius: '8px' }}",
    "style={{ boxShadow: '0 1px 2px black' }}",
    "style={{ lineHeight: 1.2, fontWeight: 600 }}",
    'font-weight: bold;',
    'className="drop-shadow-md"',
    'className="inset-shadow-sm"',
    'className="font-[600]"',
  ])('valor solto em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="rounded-controle rounded-cartao rounded-miudo rounded-pill rounded-full rounded-none"',
    'className="rounded-t-cartao md:rounded-b-controle"',
    'className="shadow-sobreposto hover:shadow-destaque-hover shadow-none"',
    'className="text-sm text-base text-3xl text-mini text-texto-primario text-balance"',
    'className="font-semiforte font-medio font-texto font-display"',
    'className="leading-texto leading-compacta tracking-marcador"',
    'box-shadow: none;',
    'box-shadow: var(--shadow-halo);',
    'font-size: unset;',
    'font-weight: unset;',
    "style={{ boxShadow: 'none', borderRadius: 'var(--radius-cartao)' }}",
    'className="drop-shadow-none inset-shadow-none"',
    '// cantos arredondados (rounded) no cartão',
    'className="rounded-md" // token-ok: ponte do template, sai na etapa 6',
  ])('token em %s', (line) => {
    expect(violations(line)).toEqual([])
  })

  test('exceção sem motivo não vale', () => {
    expect(violations('className="rounded-md" // token-ok:')).not.toEqual([])
  })
})

describe('nenhum raio, sombra ou tipografia fora dos tokens nos arquivos base', () => {
  test.each(GUARDED.flatMap(filesUnder))('%s', (file) => {
    expect(violations(readFileSync(file, 'utf8'))).toEqual([])
  })
})
