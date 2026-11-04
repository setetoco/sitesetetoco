import { describe, expect, test } from 'vitest'
import { USAGE_PAIRS } from './pairs.ts'
import { evaluatePairs } from './run.ts'
import { readRepoColorTokens } from './tokens.ts'

describe('evaluatePairs', () => {
  test('reprova par abaixo do limiar e aprova o que passa', () => {
    const tokens = new Map([
      ['texto-primario', '#241b12'],
      ['texto-desabilitado', '#b0a89c'],
      ['superficie-base', '#faf7f1'],
    ])
    const pairs = [
      { name: 'ok', foreground: 'texto-primario', background: 'superficie-base', kind: 'text' },
      {
        name: 'fraco',
        foreground: 'texto-desabilitado',
        background: 'superficie-base',
        kind: 'text',
      },
    ] as const
    const result = evaluatePairs(tokens, pairs)
    expect(result.map((r) => [r.name, r.passed])).toEqual([
      ['ok', true],
      ['fraco', false],
    ])
  })

  test('par de componente usa o limiar de 3:1', () => {
    // #949494 sobre branco ≈ 3,03:1: passa como componente, reprova como texto.
    const tokens = new Map([
      ['cinza', '#949494'],
      ['branco', '#ffffff'],
    ])
    const [ui, texto] = evaluatePairs(tokens, [
      { name: 'ui', foreground: 'cinza', background: 'branco', kind: 'ui' },
      { name: 'texto', foreground: 'cinza', background: 'branco', kind: 'text' },
    ])
    expect(ui?.passed).toBe(true)
    expect(texto?.passed).toBe(false)
  })

  test('token ausente é erro nomeado, nunca aprovação silenciosa', () => {
    expect(() =>
      evaluatePairs(new Map(), [
        { name: 'x', foreground: 'foco', background: 'superficie-base', kind: 'ui' },
      ]),
    ).toThrow(/foco/)
  })
})

describe('gate do repo', () => {
  test('todos os pares de uso passam sobre os tokens de tokens.css', () => {
    const failed = evaluatePairs(readRepoColorTokens()).filter((r) => !r.passed)
    expect(failed).toEqual([])
  })
})

describe('USAGE_PAIRS', () => {
  test('nenhum par repetido (mesmo primeiro plano, fundo e tipo)', () => {
    const keys = USAGE_PAIRS.map((p) => `${p.foreground}/${p.background}/${p.kind}`)
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
  })
})
