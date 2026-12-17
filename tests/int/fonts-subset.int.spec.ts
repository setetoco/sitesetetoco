import { readFileSync, statSync } from 'node:fs'

import * as fontkit from 'fontkit'
import { describe, expect, test } from 'vitest'

/**
 * As fontes do site são recortes latin + latin-ext (src/fonts/FONTES.md): a Inter
 * cheia (grego, cirílico) disputava a rede com a foto do LCP no celular lento.
 * Este teste prende o recorte: todo caractere do pt-BR e da loja continua, os
 * eixos variáveis e o `tnum` (docs/04-frontend/marca.md, Identidade 6) também; grego e
 * cirílico ficam de fora; a Inter não volta a crescer.
 */

const PT_BR = 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ'
const DIGITS = '0123456789'
/** `≥ ≤`: os cartões de breakpoint do /design-system. */
const SYMBOLS = 'R$%–—…“”‘’·•€™≥≤'

/** Recorte gerado: 208.468 B (a cheia tinha 352.240 B); teto = +5 %. */
const INTER_MAX_BYTES = 218_892

const FONTS = [
  {
    file: 'src/fonts/InterVariable-4.1-latin.woff2',
    axes: { opsz: [14, 32], wght: [100, 900] },
    // setas: "Ver todos →" e a tecla ↵ da busca (font-texto)
    chars: PT_BR + DIGITS + SYMBOLS + '→←↵',
  },
  {
    file: 'src/fonts/Lora-wght-3.021-latin.woff2',
    axes: { wght: [400, 700] },
    // a Lora 3.021 não tem setas nem no arquivo cheio: o título usa o fallback para elas
    chars: PT_BR + DIGITS + SYMBOLS,
  },
] as const

// `create` (dos bytes) em vez de `openSync`: os tipos do fontkit 3 só têm o `openSync` na
// condição `node`, e o tsconfig resolve pela condição padrão.
const open = (file: string) => fontkit.create(readFileSync(file)) as fontkit.Font

describe.each(FONTS)('$file', ({ file, axes, chars }) => {
  const font = open(file)

  test('tem todo caractere do pt-BR, os dígitos e os símbolos da loja', () => {
    const missing = [...chars].filter((c) => !font.hasGlyphForCodePoint(c.codePointAt(0)!))
    expect(missing).toEqual([])
  })

  test('mantém os eixos variáveis com as faixas do arquivo original', () => {
    const kept = Object.fromEntries(
      Object.entries(font.variationAxes).map(([tag, axis]) => [tag, [axis?.min, axis?.max]]),
    )
    expect(kept).toEqual(axes)
  })

  test('mantém o tnum: com ele os dígitos têm a mesma largura (sem ele, não)', () => {
    const advances = (features?: string[]) =>
      new Set(font.layout(DIGITS, features).positions.map((p) => p.xAdvance))
    expect(advances(['tnum']).size).toBe(1)
    expect(advances().size).toBeGreaterThan(1)
  })

  test('sem grego nem cirílico', () => {
    expect(font.hasGlyphForCodePoint('Ж'.codePointAt(0)!)).toBe(false)
    expect(font.hasGlyphForCodePoint('Ω'.codePointAt(0)!)).toBe(false)
    const foreign = font.characterSet.filter((cp) => cp >= 0x0370 && cp <= 0x052f)
    expect(foreign).toEqual([])
  })
})

test('a Inter recortada fica abaixo do teto de tamanho', () => {
  expect(statSync(FONTS[0].file).size).toBeLessThanOrEqual(INTER_MAX_BYTES)
})
