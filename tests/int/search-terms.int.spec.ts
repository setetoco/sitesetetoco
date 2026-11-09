import { describe, expect, test } from 'vitest'

import {
  expandSynonyms,
  MAX_QUERY_CHARS,
  MAX_QUERY_WORDS,
  searchTerms,
  STOPWORDS,
} from '@/lib/search/terms'

/** Termos da busca (puro): o que o cliente digitou vira palavras para comparar, com sinônimos. */

describe('searchTerms', () => {
  test('normaliza, tira palavras vazias e mantém números', () => {
    expect(searchTerms('Vela de 7 dias para OGUN')).toEqual(['vela', '7', 'dias', 'ogun'])
  })

  test('limites: 64 caracteres e 6 palavras', () => {
    expect(MAX_QUERY_CHARS).toBe(64)
    expect(MAX_QUERY_WORDS).toBe(6)
  })

  test('busca de 500 caracteres vira no máximo 6 termos', () => {
    const words = Array.from({ length: 100 }, (_, i) => `vela${i}`)
    const q = words.join(' ').padEnd(500, 'x').slice(0, 500)
    expect(q).toHaveLength(500)
    const terms = searchTerms(q)
    expect(terms.length).toBeLessThanOrEqual(MAX_QUERY_WORDS)
    expect(terms).toEqual(words.slice(0, 6))
  })

  test('corta em 64 caracteres antes de separar as palavras', () => {
    expect(searchTerms(`${' '.repeat(60)}velas`)).toEqual(['vela'])
    expect(searchTerms(`${'x'.repeat(64)} ogun`)).toEqual(['x'.repeat(64)])
  })

  test('só símbolos de SQL viram nada', () => {
    expect(searchTerms('%_\\')).toEqual([])
    expect(searchTerms("'; --")).toEqual([])
  })

  test('vazio ou só espaços vira nada', () => {
    expect(searchTerms('')).toEqual([])
    expect(searchTerms('   ')).toEqual([])
  })

  test('separa por espaço e pontuação', () => {
    expect(searchTerms('vela,ogum/oxum-iemanjá.guia')).toEqual([
      'vela',
      'ogum',
      'oxum',
      'iemanja',
      'guia',
    ])
  })

  test('tira letras soltas, mas mantém número de um dígito', () => {
    expect(searchTerms('Vela b 7 x')).toEqual(['vela', '7'])
  })

  test('todas as palavras vazias saem', () => {
    expect(STOPWORDS).toEqual(
      new Set([
        'de',
        'da',
        'do',
        'das',
        'dos',
        'para',
        'pra',
        'com',
        'e',
        'o',
        'a',
        'os',
        'as',
        'em',
        'no',
        'na',
      ]),
    )
    expect(searchTerms('de da do das dos para pra com')).toEqual([])
    expect(searchTerms('e o a os as em no na')).toEqual([])
    expect(searchTerms('DE Pra Já')).toEqual(['ja'])
  })

  test('sem repetidas, e a repetida não gasta vaga das 6', () => {
    expect(searchTerms('vela Vela VELA velá')).toEqual(['vela'])
    expect(searchTerms('vela vela guia guia ogum oxum exu iansa xango')).toEqual([
      'vela',
      'guia',
      'ogum',
      'oxum',
      'exu',
      'iansa',
    ])
  })
})

describe('expandSynonyms', () => {
  test('termo do grupo ganha os sinônimos normalizados', () => {
    expect(expandSynonyms(['iemanja'], [['Iemanjá', 'Yemanjá', 'Janaína']])).toEqual([
      ['iemanja', 'yemanja', 'janaina'],
    ])
  })

  test('termo fora dos grupos fica sozinho; a ordem dos termos se mantém', () => {
    const groups = [['Iemanjá', 'Yemanjá']]
    expect(expandSynonyms(['vela', 'iemanja'], groups)).toEqual([['vela'], ['iemanja', 'yemanja']])
    expect(expandSynonyms(['vela'], [])).toEqual([['vela']])
    expect(expandSynonyms([], groups)).toEqual([])
  })

  test('sinônimo de várias palavras entra inteiro', () => {
    expect(expandSynonyms(['guia'], [['Guia', 'Fio  de Contas']])).toEqual([
      ['guia', 'fio de contas'],
    ])
  })

  test('grupo com 1 termo, termos vazios ou repetidos é ignorado', () => {
    expect(expandSynonyms(['vela'], [['vela']])).toEqual([['vela']])
    expect(expandSynonyms(['vela'], [['vela', '', '   ']])).toEqual([['vela']])
    expect(expandSynonyms(['vela'], [['Vela', 'vela', 'VELÁ']])).toEqual([['vela']])
    expect(expandSynonyms(['vela'], [['', '  ']])).toEqual([['vela']])
  })

  test('termo vazio do grupo some, o resto vale', () => {
    expect(expandSynonyms(['vela'], [['Vela', '', 'Círio', ' ']])).toEqual([['vela', 'cirio']])
  })

  test('termo em dois grupos (salvo antes da validação) junta tudo sem repetir', () => {
    expect(
      expandSynonyms(
        ['vela'],
        [
          ['vela', 'círio'],
          ['Círio', 'Vela', 'candela'],
        ],
      ),
    ).toEqual([['vela', 'cirio', 'candela']])
  })
})
