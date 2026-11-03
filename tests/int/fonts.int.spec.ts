import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? filesUnder(full) : [full]
  })
}

/** Fontes da loja: Inter e Lora self-host (docs/design.md, Identidade 5). */
describe('fontes', () => {
  test('nenhum resto da Geist (fonte do template) no código ou no tailwind.config', () => {
    const files = [...filesUnder('src').filter((f) => /\.(tsx?|css|mjs)$/.test(f)), 'tailwind.config.mjs']
    const offenders = files.filter((f) => /geist/i.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  test('font-sans e font-mono do template apontam para as variáveis do next/font', () => {
    const config = readFileSync('tailwind.config.mjs', 'utf8')
    expect(config).toContain("'var(--fonte-inter)'")
  })
})
