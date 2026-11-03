import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * Cor só por token (docs/design.md, Tokens 1). Vale para os arquivos novos do
 * design system; as páginas do template ficam de fora até serem refeitas
 * (etapas 6–13). Cor literal só em `src/app/(app)/tokens.css`.
 */
const GUARDED = [
  'src/app/(app)/globals.css',
  'src/components/store',
  'src/components/brand',
  'src/app/(app)/design-system',
  'src/lib/brand.ts',
]

const LITERAL_COLOR = /#[0-9a-f]{3,8}\b|\b(?:oklch|oklab|rgba?|hsla?)\(/i
const DEFAULT_PALETTE_CLASS =
  /\b(?:bg|text|border|ring|fill|stroke|outline|from|to|via|shadow|decoration)-(?:white|black|neutral|gray|slate|zinc|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)\b/

function filesUnder(entry: string): string[] {
  if (!existsSync(entry)) return []
  if (statSync(entry).isFile()) return [entry]
  return readdirSync(entry).flatMap((name) => filesUnder(path.join(entry, name)))
}

describe('nenhuma cor fora dos tokens nos arquivos do design system', () => {
  const files = GUARDED.flatMap(filesUnder)

  test('há arquivos vigiados', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  test.each(files)('%s não tem cor literal nem classe da paleta padrão', (file) => {
    const lines = readFileSync(file, 'utf8').split('\n')
    const offenders = lines
      .map((line, i) => ({ line: i + 1, text: line.trim() }))
      .filter(({ text }) => LITERAL_COLOR.test(text) || DEFAULT_PALETTE_CLASS.test(text))
    expect(offenders).toEqual([])
  })
})
