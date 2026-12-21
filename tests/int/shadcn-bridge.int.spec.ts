import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { readRepoColorTokens } from '../../scripts/contrast/tokens.ts'
import { TEXT_THRESHOLD, contrastRatio } from '../../scripts/contrast/wcag.ts'

/**
 * A ponte shadcn → tokens (globals.css) cria pares que o gate não vê: o
 * template pinta `bg-error`/`bg-success`/`bg-warning` como FUNDO com o texto
 * padrão (`--foreground`) por cima (Message; o OrderStatus saiu na parte 5 do checkout).
 */
const css = readFileSync('src/app/(app)/globals.css', 'utf8')
const tokens = readRepoColorTokens()

function bridged(name: string): string {
  const token = new RegExp(`--${name}:\\s*var\\(--color-([a-z0-9-]+)\\)`).exec(css)?.[1]
  const hex = token ? tokens.get(token) : undefined
  if (!hex) throw new Error(`--${name} não aponta para um token de cor sólido`)
  return hex
}

describe('ponte shadcn → tokens', () => {
  test.each(['error', 'success', 'warning'])('texto padrão sobre bg-%s passa 4,5:1', (name) => {
    expect(contrastRatio(bridged('foreground'), bridged(name))).toBeGreaterThanOrEqual(
      TEXT_THRESHOLD,
    )
  })

  test('texto principal sobre o fundo e sobre o cartão passa 4,5:1', () => {
    expect(contrastRatio(bridged('foreground'), bridged('background'))).toBeGreaterThanOrEqual(
      TEXT_THRESHOLD,
    )
    expect(contrastRatio(bridged('card-foreground'), bridged('card'))).toBeGreaterThanOrEqual(
      TEXT_THRESHOLD,
    )
    expect(contrastRatio(bridged('primary-foreground'), bridged('primary'))).toBeGreaterThanOrEqual(
      TEXT_THRESHOLD,
    )
  })

  test('texto sobre o fundo destrutivo passa 4,5:1', () => {
    expect(
      contrastRatio(bridged('destructive-foreground'), bridged('destructive')),
    ).toBeGreaterThanOrEqual(TEXT_THRESHOLD)
  })
})
