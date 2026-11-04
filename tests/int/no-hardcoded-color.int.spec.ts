import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { filesUnder, GUARDED, NOT_CREATED_YET } from '../helpers/guarded'

/**
 * Cor só por token (docs/design.md, Tokens 1). Cor literal só em
 * `src/app/(app)/tokens.css`. Pastas vigiadas: tests/helpers/guarded.ts.
 */

/** Exceções com motivo. */
const ALLOWED = [
  // fundo tintado do bloco Banner do template (src/blocks/Banner); sai quando o bloco for refeito
  /^@source inline\("bg-(?:error|success|warning)\/30"\);$/,
]

// Paletas do Tailwind instalado (lidas do theme.css: inclui as novas, como taupe e mauve).
const PALETTE = [
  'white',
  'black',
  ...new Set(
    [
      ...readFileSync('node_modules/tailwindcss/theme.css', 'utf8').matchAll(
        /--color-([a-z]+)-50:/g,
      ),
    ].map((m) => m[1]),
  ),
].join('|')
const COLOR_UTILITY =
  'bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|inset-ring|fill|stroke|outline|from|to|via|shadow|inset-shadow|drop-shadow|text-shadow|decoration|divide|placeholder|caret|accent'
// Cores nomeadas do CSS (CSS Color 4), menos as palavras-chave sem cor (transparent, currentColor).
const NAMED = `aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen`
// Propriedade CSS (ou chave de style) que leva cor, inclusive nos atalhos border/outline/box-shadow.
const COLOR_PROPERTY =
  '(?<![\\w-])(?:fill|stroke|color|background(?:-?[Cc]olor)?|border(?:-[a-z]+)*(?:-?[Cc]olor)?|outline(?:-?[Cc]olor)?|box-?[Ss]hadow|text-?[Ss]hadow|text-?[Dd]ecoration(?:-?[Cc]olor)?|caret-?[Cc]olor|accent-?[Cc]olor)'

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
  // cor com transparência (`bg-x/50`, `ring-x/20`): o gate de contraste mede o token cheio,
  // não a mistura (text-sm/6 é tamanho/altura de linha e passa)
  [
    'cor com transparência',
    new RegExp(
      `(?<![\\w-])(?:${COLOR_UTILITY})-(?!(?:xs|sm|base|lg|xl|\\dxl|mini)/)[a-z][a-z-]*/\\d+`,
    ),
  ],
  [
    'cor por nome',
    new RegExp(`${COLOR_PROPERTY}\\s*[=:]\\s*\\{?[^;]*?(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'i'),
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
    'border: 1px solid red;',
    "style={{ outline: '2px solid crimson' }}",
    'box-shadow: 0 0 0 1px tan;',
    'className="bg-superficie-base/50"',
    'className="aria-invalid:ring-destructive/20"',
    'className="hover:bg-primary/90"',
    'className="border-borda-enfase/40"',
    'className="bg-taupe-100"',
    'className="text-mauve-500"',
    'className="border-olive-300"',
    'className="fill-mist-200"',
  ])('cor solta em %s', (line) => {
    expect(violations(line)).not.toEqual([])
  })

  test.each([
    'className="bg-superficie-base text-texto-primario border-borda-enfase"',
    'className="text-[13px] ring-[3px] border-[3px] shadow-[0_1px_2px]"',
    'stroke="currentColor"',
    'className="divide-borda-padrao"',
    'className="text-sm text-balance bg-transparent"',
    'className="text-sm/6 text-texto-primario"',
    'border: 1px solid var(--color-borda-padrao);',
    'className="w-1/2 -translate-x-1/2 border-transparent"',
    'transition: border-color 150ms;',
  ])('token ou valor sem cor em %s', (line) => {
    expect(violations(line)).toEqual([])
  })
})

describe('nenhuma cor fora dos tokens nos arquivos base', () => {
  const files = GUARDED.flatMap(filesUnder)

  test('há arquivos vigiados em todas as pastas', () => {
    for (const entry of GUARDED.filter((e) => !NOT_CREATED_YET.includes(e))) {
      expect(filesUnder(entry).length, entry).toBeGreaterThan(0)
    }
  })

  // Pasta que já existe não pode ficar em NOT_CREATED_YET: a lista só serve para pular o que ainda não foi criado.
  test('NOT_CREATED_YET só lista pastas que ainda não existem', () => {
    for (const entry of NOT_CREATED_YET) {
      expect(existsSync(entry), `${entry} já existe: tire de NOT_CREATED_YET`).toBe(false)
    }
  })

  test.each(files)('%s', (file) => {
    expect(violations(readFileSync(file, 'utf8'))).toEqual([])
  })
})

// cor literal num teste e2e: hex (curto ou longo) ou função de cor. Seletor `#id` não conta,
// salvo id feito só de letras a–f com 3 a 8 caracteres (ex.: `#add`): esse parece hex, renomear.
const E2E_LITERAL = /(?<![\w-])#[0-9a-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/i

describe('o guarda de cor dos e2e reconhece', () => {
  test.each([
    "expect(bg).toBe('rgb(74, 53, 39)')",
    "expect(bg).toBe('#fff')",
    "expect(bg).toBe('#4a3527')",
    "expect(c).toBe('hsl(20 30% 20%)')",
    "expect(c).toBe('oklch(40% 0.05 50)')",
  ])('cor literal em %s', (line) => expect(E2E_LITERAL.test(line)).toBe(true))

  test.each([
    "page.locator('#conteudo')",
    "page.locator('#ds-email')",
    "page.locator('#adicionar')",
  ])('seletor, não cor: %s', (line) => expect(E2E_LITERAL.test(line)).toBe(false))
})

describe('testes e2e leem a cor do token (tests/helpers/tokens.ts), sem repetir o valor', () => {
  test.each(filesUnder('tests/e2e').filter((f) => f.endsWith('.ts')))('%s', (file) => {
    const literal = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => E2E_LITERAL.test(line))
    expect(literal).toEqual([])
  })
})
