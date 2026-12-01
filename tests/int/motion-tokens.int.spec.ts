import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

/**
 * Movimento reduzido nos tokens (docs/design.md, Acessibilidade 9): todo token de
 * duração e de atraso de animação de `tokens.css` é zerado no bloco
 * `prefers-reduced-motion`. A regra global de lá corta a duração, mas não o
 * `animation-delay`: um atraso esquecido deixaria o elemento invisível (a entrada
 * começa transparente) até o atraso passar.
 */
const css = readFileSync('src/app/(app)/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const MOTION_TOKEN = /(--(?:duracao|atraso)-[a-z0-9-]+)\s*:\s*([^;]+);/g

/** O conteúdo do bloco `@media (prefers-reduced-motion: reduce) { … }`, chaves equilibradas. */
function reducedMotionBlock(): string {
  const start = css.indexOf('@media (prefers-reduced-motion: reduce)')
  expect(start, 'bloco de movimento reduzido em tokens.css').toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  throw new Error('bloco de movimento reduzido sem fechamento')
}

describe('tokens de movimento', () => {
  test('todo token de duração e de atraso é zerado com movimento reduzido', () => {
    const reduced = reducedMotionBlock()
    const declared = new Set(
      [...css.replace(reduced, '').matchAll(MOTION_TOKEN)].map(([, name]) => name!),
    )
    const zeroed = new Map(
      [...reduced.matchAll(MOTION_TOKEN)].map(([, name, value]) => [name!, value!.trim()]),
    )

    expect(declared.size, 'tokens de duração em tokens.css').toBeGreaterThan(0)
    expect(
      [...declared].filter((name) => zeroed.get(name) !== '0ms'),
      'tokens que seguem animando com movimento reduzido',
    ).toEqual([])
  })
})
