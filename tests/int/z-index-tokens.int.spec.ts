import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { cn } from '@/utilities/cn'
import { TOKEN_SCALES } from '@/utilities/tokenScales'

import { filesUnder, GUARDED } from '../helpers/guarded'

/**
 * Camadas (z-index) só por token (docs/04-frontend/design-system.md, Camadas). A ordem mora num
 * lugar só: tokens.css. Número solto em componente reprova.
 */
const TOKENS_CSS = 'src/app/(app)/tokens.css'

/** De baixo para cima (a lista mora em tokenScales; cn.int.spec confere com o CSS). */
const LAYERS = TOKEN_SCALES['z-index']

const LAYER_NAMES = LAYERS.join('|')

const RULES: [string, RegExp][] = [
  // z-50, -z-10, z-[60], z-(--x), md:z-10…; só os nomes de LAYERS passam
  [
    'classe z-*',
    new RegExp(`(?<![\\w-])-?z-(?!(?:${LAYER_NAMES})(?![\\w-])|index(?![\\w-]))[\\w[(]`),
  ],
  ['z-index no CSS', /(?<![\w-])z-index\s*:(?!\s*var\(--z-index-)/],
  ['zIndex no estilo', /\bzIndex\s*:/],
]

function violations(text: string): string[] {
  return text
    .split('\n')
    .flatMap((line) =>
      RULES.filter(([, re]) => re.test(line)).map(([name]) => `${name}: ${line.trim()}`),
    )
}

function layerValues(): Record<string, number> {
  const css = readFileSync(TOKENS_CSS, 'utf8')
  return Object.fromEntries(
    [...css.matchAll(/--z-index-([a-z-]+):\s*(\d+);/g)].map((m) => [m[1]!, Number(m[2])]),
  )
}

describe('o guarda de camadas reconhece', () => {
  test.each([
    'className="z-50"',
    'className="fixed z-10"',
    'className="-z-10"',
    'className="z-[60]"',
    'className="z-(--minha-camada)"',
    'className="data-[state=open]:z-40"',
    'className="z-auto"',
    'className="z-modalzinho"',
    'z-index: 3;',
    'z-index: calc(var(--z-index-modal) + 1);',
    'style={{ zIndex: 5 }}',
  ])('camada solta em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="z-fixo"',
    'className="after:z-link-esticado"',
    'className="data-[state=open]:z-modal"',
    'z-index: var(--z-index-toast);',
    '--z-index-modal: 220;',
    'className="size-4 gap-2"',
    "import { z } from 'zod'",
  ])('token ou outra coisa em %s', (line) => {
    expect(violations(line)).toEqual([])
  })
})

describe('tokens de camada', () => {
  test('existem todos, em ordem crescente, sem empate', () => {
    const values = layerValues()
    expect(Object.keys(values).sort()).toEqual([...LAYERS].sort())
    const ordered = LAYERS.map((name) => values[name]!)
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b))
    expect(new Set(ordered).size).toBe(ordered.length)
  })

  test('cn: a última camada vence', () => {
    expect(cn('z-fixo z-modal')).toBe('z-modal')
  })
})

describe('nenhuma camada fora dos tokens nos arquivos base', () => {
  const files = [...GUARDED.flatMap(filesUnder), TOKENS_CSS]
  test.each(files)('%s', (file) => {
    expect(violations(readFileSync(file, 'utf8'))).toEqual([])
  })
})
