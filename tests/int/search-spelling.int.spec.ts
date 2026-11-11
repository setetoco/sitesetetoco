import { describe, expect, test } from 'vitest'

import { restoreSpelling } from '@/lib/search/spelling'

/** "Você quis dizer" (puro): a palavra do índice ("micanga") volta à grafia do cadastro ("miçanga"). */

describe('restoreSpelling', () => {
  test('a grafia do cadastro, em minúsculas; maiúscula/minúscula é a mesma grafia', () => {
    expect(restoreSpelling('micanga', ['Guia de miçangas', 'Miçanga'])).toBe('miçanga')
    expect(restoreSpelling('micanga', ['Miçanga', 'Guia de miçanga'])).toBe('miçanga')
  })

  test('cada palavra da sugestão, na ordem', () => {
    expect(restoreSpelling('vela branca', ['Vela branca'])).toBe('vela branca')
    expect(restoreSpelling('guia iemanja', ['Guia de Iemanjá'])).toBe('guia iemanjá')
  })

  test('duas grafias reais diferentes: a normalizada', () => {
    expect(restoreSpelling('ogum', ['Ogum', 'Ogúm'])).toBe('ogum')
    expect(restoreSpelling('ogum', ['Ogúm', 'Ogum'])).toBe('ogum')
  })

  test('palavra sem fonte: a própria', () => {
    expect(restoreSpelling('micanga', ['Vela branca'])).toBe('micanga')
    expect(restoreSpelling('micanga', [])).toBe('micanga')
  })

  test('a palavra é separada como no índice (pontuação separa; acento decomposto não)', () => {
    expect(restoreSpelling('kit oxum iemanja', ['Kit Oxum/Iemanjá'])).toBe('kit oxum iemanjá')
    expect(restoreSpelling('oxossi', ['Guia de Oxo\u0301ssi'])).toBe('oxóssi')
    expect(restoreSpelling('osun', ['Ọ\u0300ṣun'])).toBe('ọ\u0300ṣun')
  })
})
