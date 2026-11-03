import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { filesUnder, GUARDED } from '../helpers/guarded'

/**
 * Cor só por token (docs/design.md, Tokens 1). Cor literal só em
 * `src/app/(app)/tokens.css`. Pastas vigiadas: tests/helpers/guarded.ts.
 */

/** Exceções com motivo. */
const ALLOWED = [
  // themeColor do viewport: metadado fora do CSS, amarrado ao token por scripts/contrast/brand-assets.test.ts
  /^\s*themeColor: '#[0-9a-f]{6}',/i,
  // variantes `ghost` e `nav` do template no botão: saem quando as páginas dele forem refeitas
  /^\s*(?:ghost:\s*)?'relative shrink-0 whitespace-nowrap rounded-md text-primary\/50 hover:text-primary/,
  /^\s*nav: 'relative shrink-0 whitespace-nowrap rounded-md text-primary\/50/,
]

const PALETTE =
  'white|black|neutral|gray|slate|zinc|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const COLOR_UTILITY =
  'bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|outline|from|to|via|shadow|inset-shadow|drop-shadow|decoration|divide|placeholder|caret|accent'
const NAMED = `${PALETTE}|grey|silver|gold|brown|navy|maroon|olive|aqua|magenta`

const RULES: [string, RegExp][] = [
  ['hex', /#[0-9a-f]{3,8}\b/i],
  ['função de cor', /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|color-mix)\(/i],
  [
    'classe da paleta padrão',
    new RegExp(`(?<![\\w-])(?:${COLOR_UTILITY})-(?:${PALETTE})(?:-\\d+)?(?:/\\d+)?\\b`),
  ],
  // valor arbitrário de cor (comprimentos como text-[13px] ou ring-[3px] passam)
  [
    'valor arbitrário',
    new RegExp(`(?<![\\w-])(?:${COLOR_UTILITY})-\\[(?![\\d.]|calc\\()[^\\]]+\\]`),
  ],
  // texto com transparência: o gate de contraste mede o token cheio, não a mistura
  // (text-sm/6 é tamanho/altura de linha e passa)
  [
    'texto com transparência',
    /(?<![\w-])text-(?!(?:xs|sm|base|lg|xl|\dxl|mini)\/)[a-z][a-z-]*\/\d+/,
  ],
  [
    'cor por nome',
    new RegExp(
      `(?:\\bfill|\\bstroke|\\bcolor|background(?:-?[Cc]olor)?|border-?[Cc]olor)\\s*[=:]\\s*\\{?\\s*['"]?(?:${NAMED})\\b`,
      'i',
    ),
  ],
]

function violations(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => !ALLOWED.some((ok) => ok.test(line)))
    .flatMap((line) =>
      RULES.filter(([, re]) => re.test(line)).map(([name]) => `${name}: ${line.trim()}`),
    )
}

describe('o guarda de cor reconhece', () => {
  test.each([
    'className="bg-neutral-100"',
    'className="border-t-neutral-200"',
    'className="border-x-red-500"',
    'className="divide-gray-200"',
    'className="placeholder-zinc-400 caret-blue-500 accent-pink-500"',
    'className="ring-offset-white"',
    'className="bg-black/80"',
    'className="bg-[red]"',
    'className="text-[#333]"',
    "style={{ color: 'white' }}",
    'fill="black"',
    'background-color: red;',
    'color: lab(50% 40 59);',
    'color: lch(52% 72 56);',
    'color: hwb(12 50% 0%);',
    'color: color-mix(in srgb, red, blue);',
    'stroke: #faf7f1;',
    'className="text-primary/50"',
    'className="hover:text-texto-secundario/80"',
  ])('cor solta em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="bg-superficie-base text-texto-primario border-borda-enfase"',
    'className="text-[13px] ring-[3px] border-[3px] shadow-[0_1px_2px]"',
    'stroke="currentColor"',
    'className="divide-borda-padrao"',
    "themeColor: '#faf7f1',",
    'className="text-sm text-balance bg-transparent"',
    'className="text-sm/6 text-texto-primario"',
  ])('token ou valor sem cor em %s', (line) => {
    expect(violations(line)).toEqual([])
  })
})

describe('nenhuma cor fora dos tokens nos arquivos base', () => {
  const files = GUARDED.flatMap(filesUnder)

  test('há arquivos vigiados em todas as pastas', () => {
    for (const entry of GUARDED) {
      expect(filesUnder(entry).length, entry).toBeGreaterThan(0)
    }
  })

  test.each(files)('%s', (file) => {
    expect(violations(readFileSync(file, 'utf8'))).toEqual([])
  })
})
