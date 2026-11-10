import { describe, expect, test } from 'vitest'

import {
  expandSynonyms,
  isSearch,
  MAX_QUERY_CHARS,
  MAX_QUERY_WORDS,
  normalizePhrase,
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

describe('isSearch (a regra única da /shop?q= e da paleta)', () => {
  test('busca: alguma palavra que conta, mesmo um número solto ("a 7" → 7)', () => {
    expect(isSearch('vela')).toBe(true)
    expect(isSearch('a 7')).toBe(true)
    expect(isSearch('7')).toBe(true)
    expect(isSearch('ve')).toBe(true)
  })

  test('não busca: nulo, vazio, só palavras vazias, letra solta ou pontuação', () => {
    expect(isSearch(null)).toBe(false)
    expect(isSearch('')).toBe(false)
    expect(isSearch('de')).toBe(false)
    expect(isSearch('de para o')).toBe(false)
    expect(isSearch('v')).toBe(false)
    expect(isSearch('- / ?')).toBe(false)
  })
})

describe('expandSynonyms', () => {
  /** Um lugar: o que o cliente digitou (frase normalizada) e o que o grupo acrescenta. */
  const slot = (typed: string, ...synonyms: string[]) => ({ typed, synonyms })

  test('termo do grupo ganha os sinônimos normalizados', () => {
    expect(expandSynonyms(['iemanja'], [['Iemanjá', 'Yemanjá', 'Janaína']])).toEqual([
      slot('iemanja', 'yemanja', 'janaina'),
    ])
  })

  test('termo fora dos grupos fica sozinho; a ordem dos termos se mantém', () => {
    const groups = [['Iemanjá', 'Yemanjá']]
    expect(expandSynonyms(['vela', 'iemanja'], groups)).toEqual([
      slot('vela'),
      slot('iemanja', 'yemanja'),
    ])
    expect(expandSynonyms(['vela'], [])).toEqual([slot('vela')])
    expect(expandSynonyms([], groups)).toEqual([])
  })

  test('sinônimo de várias palavras entra inteiro', () => {
    expect(expandSynonyms(['guia'], [['Guia', 'Fio  de Contas']])).toEqual([
      slot('guia', 'fio de contas'),
    ])
  })

  test('grupo com 1 termo, termos vazios ou repetidos é ignorado', () => {
    expect(expandSynonyms(['vela'], [['vela']])).toEqual([slot('vela')])
    expect(expandSynonyms(['vela'], [['vela', '', '   ']])).toEqual([slot('vela')])
    expect(expandSynonyms(['vela'], [['Vela', 'vela', 'VELÁ']])).toEqual([slot('vela')])
    expect(expandSynonyms(['vela'], [['', '  ']])).toEqual([slot('vela')])
  })

  test('termo vazio do grupo some, o resto vale', () => {
    expect(expandSynonyms(['vela'], [['Vela', '', 'Círio', ' ']])).toEqual([slot('vela', 'cirio')])
  })

  test('termo em dois grupos (salvo antes da validação): vale o primeiro grupo', () => {
    expect(
      expandSynonyms(
        ['vela'],
        [
          ['vela', 'círio'],
          ['Círio', 'Vela', 'candela'],
        ],
      ),
    ).toEqual([slot('vela', 'cirio')])
  })

  const guiaGroup = [['Guia', 'Fio de Contas', 'Colar']]

  test('sinônimo de várias palavras digitado vira um só lugar com o grupo inteiro', () => {
    expect(expandSynonyms(searchTerms('fio de contas'), guiaGroup)).toEqual([
      slot('fio de contas', 'guia', 'colar'),
    ])
    expect(expandSynonyms(searchTerms('guia'), guiaGroup)).toEqual([
      slot('guia', 'fio de contas', 'colar'),
    ])
  })

  test('grupo com hífen casa com o que o cliente digita, sem repetir após normalizar', () => {
    const groups = [['Pombagira', 'Pomba-gira', 'Pomba Gira']]
    expect(expandSynonyms(searchTerms('pomba-gira'), groups)).toEqual([
      slot('pomba gira', 'pombagira'),
    ])
    expect(expandSynonyms(searchTerms('pomba gira'), groups)).toEqual([
      slot('pomba gira', 'pombagira'),
    ])
    expect(expandSynonyms(searchTerms('Pombagira'), groups)).toEqual([
      slot('pombagira', 'pomba gira'),
    ])
  })

  test('a frase casada fica no meio dos outros termos, cada um no seu lugar', () => {
    expect(expandSynonyms(searchTerms('vela fio de contas oxum'), guiaGroup)).toEqual([
      slot('vela'),
      slot('fio de contas', 'guia', 'colar'),
      slot('oxum'),
    ])
  })

  test('parte da frase sozinha não ganha o grupo da frase', () => {
    expect(expandSynonyms(searchTerms('fio'), guiaGroup)).toEqual([slot('fio')])
    expect(expandSynonyms(searchTerms('contas fio'), guiaGroup)).toEqual([
      slot('contas'),
      slot('fio'),
    ])
  })

  test('dois grupos possíveis: a frase mais longa vence; empate vale o primeiro grupo', () => {
    const groups = [
      ['Gira', 'Giro'],
      ['Pomba Gira', 'Pombagira'],
    ]
    expect(expandSynonyms(searchTerms('pomba gira'), groups)).toEqual([
      slot('pomba gira', 'pombagira'),
    ])
    expect(expandSynonyms(searchTerms('gira'), groups)).toEqual([slot('gira', 'giro')])
    expect(expandSynonyms(searchTerms('pomba gira pomba'), groups)).toEqual([
      slot('pomba gira', 'pombagira'),
    ])
    expect(expandSynonyms(searchTerms('gira pomba'), groups)).toEqual([
      slot('gira', 'giro'),
      slot('pomba'),
    ])
  })

  test('palavra curta em um grupo e frase longa em outro: a frase vence', () => {
    const groups = [
      ['Pomba', 'Pombo'],
      ['Pomba Gira', 'Pombagira'],
    ]
    expect(expandSynonyms(searchTerms('pomba gira'), groups)).toEqual([
      slot('pomba gira', 'pombagira'),
    ])
    expect(expandSynonyms(searchTerms('pomba'), groups)).toEqual([slot('pomba', 'pombo')])
  })

  test('dois termos do mesmo grupo viram dois lugares independentes', () => {
    const slots = expandSynonyms(searchTerms('vela círio'), [['Vela', 'Círio']])
    expect(slots).toEqual([slot('vela', 'cirio'), slot('cirio', 'vela')])
    expect(slots[0]).not.toBe(slots[1])
  })

  test('termo de grupo só com palavras vazias ou letra solta não entra no lugar como alternativa', () => {
    // "de" ou "a" no lugar casariam quase todo produto ("fio de contas", "vela da casa")
    expect(expandSynonyms(['vela'], [['Vela', 'de', 'a', 'Círio']])).toEqual([
      slot('vela', 'cirio'),
    ])
    expect(expandSynonyms(searchTerms('vela de guia'), [['Vela', 'de']])).toEqual([
      slot('vela'),
      slot('guia'),
    ])
  })

  test('termo de grupo só com palavras vazias não casa com nada', () => {
    expect(
      expandSynonyms(searchTerms('vela de guia'), [
        ['de', 'a'],
        ['Vela', 'Círio'],
      ]),
    ).toEqual([slot('vela', 'cirio'), slot('guia')])
  })
})

describe('normalizePhrase', () => {
  test('minúsculas, sem acento, pontuação e espaços viram um espaço só; palavras vazias ficam', () => {
    expect(normalizePhrase('  Fio  de Contas ')).toBe('fio de contas')
    expect(normalizePhrase('Pomba-gira')).toBe('pomba gira')
    expect(normalizePhrase('Exu-Mirim, o Rei!')).toBe('exu mirim o rei')
    expect(normalizePhrase('Iemanjá')).toBe('iemanja')
  })

  test('só pontuação ou vazio vira vazio', () => {
    expect(normalizePhrase('')).toBe('')
    expect(normalizePhrase(' - , ')).toBe('')
  })
})
