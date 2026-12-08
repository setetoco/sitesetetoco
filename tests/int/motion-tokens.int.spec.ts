import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

/**
 * Movimento reduzido nos tokens (docs/04-frontend/acessibilidade.md, Acessibilidade 9): todo token de
 * duração e de atraso de animação de `tokens.css` é zerado no bloco
 * `prefers-reduced-motion`. A regra global de lá corta a duração, mas não o
 * `animation-delay`: um atraso esquecido deixaria o elemento invisível (a entrada
 * começa transparente) até o atraso passar.
 */
const css = readFileSync('src/app/(app)/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const MOTION_TOKEN = /(--(?:duracao|atraso)-[a-z0-9-]+)\s*:\s*([^;]+);/g

/** O conteúdo do bloco `<cabeçalho> { … }` de `tokens.css`, chaves equilibradas. */
function blockOf(header: string): string {
  const start = css.indexOf(`${header} {`)
  expect(start, `bloco "${header}" em tokens.css`).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  throw new Error(`bloco "${header}" sem fechamento`)
}

describe('tokens de movimento', () => {
  test('todo token de duração e de atraso é zerado com movimento reduzido', () => {
    const reduced = blockOf('@media (prefers-reduced-motion: reduce)')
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

  // O e2e da Entrega lê só o nome da animação no elemento: sem o `@keyframes`, o
  // nome segue lá e nada se move. E a entrada não pode mexer no layout (CLS).
  test('a entrada tem `@keyframes` e só mexe em opacidade e transform', () => {
    const properties = [...blockOf('@keyframes entrada').matchAll(/([a-z-]+)\s*:/g)].map(
      ([, property]) => property!,
    )

    expect(properties.length, 'propriedades animadas').toBeGreaterThan(0)
    expect(
      properties.filter((property) => property !== 'opacity' && property !== 'transform'),
      'propriedades que mexem no layout',
    ).toEqual([])
  })
})
