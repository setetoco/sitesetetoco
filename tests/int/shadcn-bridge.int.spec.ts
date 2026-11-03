import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { lerTokensCorDoRepo } from '../../scripts/contraste/tokens.ts'
import { LIMIAR_TEXTO, razaoContraste } from '../../scripts/contraste/wcag.ts'

/**
 * A ponte shadcn → tokens (globals.css) cria pares que o gate não vê: o
 * template pinta `bg-error`/`bg-success`/`bg-warning` como FUNDO com o texto
 * padrão (`--foreground`) por cima (Message, OrderStatus).
 */
const css = readFileSync('src/app/(app)/globals.css', 'utf8')
const tokens = lerTokensCorDoRepo()

function bridged(name: string): string {
  const token = new RegExp(`--${name}:\\s*var\\(--color-([a-z0-9-]+)\\)`).exec(css)?.[1]
  const hex = token ? tokens.get(token) : undefined
  if (!hex) throw new Error(`--${name} não aponta para um token de cor sólido`)
  return hex
}

describe('ponte shadcn → tokens', () => {
  test.each(['error', 'success', 'warning'])(
    'texto padrão sobre bg-%s passa 4,5:1',
    (name) => {
      expect(razaoContraste(bridged('foreground'), bridged(name))).toBeGreaterThanOrEqual(LIMIAR_TEXTO)
    },
  )

  test('texto principal sobre o fundo e sobre o cartão passa 4,5:1', () => {
    expect(razaoContraste(bridged('foreground'), bridged('background'))).toBeGreaterThanOrEqual(LIMIAR_TEXTO)
    expect(razaoContraste(bridged('card-foreground'), bridged('card'))).toBeGreaterThanOrEqual(LIMIAR_TEXTO)
    expect(razaoContraste(bridged('primary-foreground'), bridged('primary'))).toBeGreaterThanOrEqual(LIMIAR_TEXTO)
  })
})
