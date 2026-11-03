import { describe, expect, test } from 'vitest'

import { cn } from '@/utilities/cn'

/** O tailwind-merge precisa conhecer os nomes próprios dos tokens (tokens.css). */
describe('cn conhece os tokens do projeto', () => {
  test('peso do token não apaga a família (font-display + font-semiforte)', () => {
    const out = cn('font-display text-2xl font-semiforte').split(' ')
    expect(out).toEqual(expect.arrayContaining(['font-display', 'font-semiforte', 'text-2xl']))
  })

  test('família do token não apaga o peso (font-texto + font-semiforte)', () => {
    const out = cn('font-texto font-semiforte').split(' ')
    expect(out).toEqual(['font-texto', 'font-semiforte'])
  })

  test('tamanho do token não apaga a cor (text-mini + text-texto-primario)', () => {
    const out = cn('text-mini text-texto-primario').split(' ')
    expect(out).toEqual(['text-mini', 'text-texto-primario'])
  })

  test('conflitos do mesmo grupo resolvem para o último', () => {
    expect(cn('font-medio font-semiforte')).toBe('font-semiforte')
    expect(cn('rounded-padrao rounded-controle')).toBe('rounded-controle')
    expect(cn('leading-texto leading-titulo')).toBe('leading-titulo')
    expect(cn('shadow-elevado shadow-sobreposto')).toBe('shadow-sobreposto')
    expect(cn('min-h-toque-minimo min-h-11')).toBe('min-h-11')
    expect(cn('text-sm text-corpo-funil')).toBe('text-corpo-funil')
    expect(cn('rounded-controle rounded-cartao')).toBe('rounded-cartao')
    expect(cn('max-w-funil max-w-loja')).toBe('max-w-loja')
  })
})

describe('TOKEN_SCALES acompanha o tokens.css', () => {
  test('cada nome próprio do tokens.css está na lista e vice-versa', async () => {
    const { readFileSync } = await import('node:fs')
    const { TOKEN_SCALES } = await import('@/utilities/tokenScales')
    const css = readFileSync('src/app/(app)/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const DEFAULT_TEXT = new Set(['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl'])
    for (const [scale, names] of Object.entries(TOKEN_SCALES)) {
      const re = new RegExp(`--${scale}-([a-z0-9-]+)\\s*:`, 'g')
      const inCss = [...css.matchAll(re)]
        .map((m) => m[1]!)
        .filter((n) => !n.endsWith('-line-height') && !(scale === 'text' && DEFAULT_TEXT.has(n)))
        .filter((n) => !(scale === 'font' && n.startsWith('weight-')))
      expect([...new Set(inCss)].sort(), scale).toEqual([...names].sort())
    }
  })
})
