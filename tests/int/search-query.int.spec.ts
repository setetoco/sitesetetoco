import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import type { Product } from '@/payload-types'
import config from '@/payload.config'
import { searchProductIds, suggestTerm } from '@/lib/search/query'
import { expandSynonyms, searchTerms, STOPWORDS } from '@/lib/search/terms'
import { SEARCH_TEXT_INDEX } from '@/plugins/search'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 7B, tarefa 21: a consulta tolerante sobre o índice de busca. Acento e
 * erro de digitação não atrapalham ("ogun" acha Ogum), cada palavra precisa
 * casar, número só casa inteiro. No banco de teste, com o carimbo do teste.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
const ids = {} as Record<
  | 'photo'
  | 'category'
  | 'orixa'
  | 'material'
  | 'guia'
  | 'iemanja'
  | 'colar'
  | 'vela7'
  | 'vela17'
  | 'ode'
  | 'pode'
  | 'unique',
  number
>
/** Palavra só deste teste (o carimbo em letras): nenhum outro arquivo a tem no índice. */
const UNIQUE = `kq${String(stamp).replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)}`
/** A palavra com erro de digitação: sem as 2 últimas letras e com outra no fim. */
const TYPO = `${UNIQUE.slice(0, -2)}w`

const db = () => payload.db as unknown as PostgresAdapter

const product = (title: string, slug: string, data: Partial<Product> = {}) =>
  payload
    .create({
      collection: 'products',
      data: {
        title: `${title} ${stamp}`,
        slug: `${slug}-consulta-${stamp}`,
        gallery: [{ image: ids.photo }],
        categories: [ids.category],
        priceInBRLEnabled: true,
        priceInBRL: 2990,
        inventory: 3,
        _status: 'published',
        ...shippingData(),
        ...data,
      },
      context,
    })
    .then((doc) => doc.id)

/** Como a loja vai chamar: o que o cliente digitou, sem grupos de sinônimos. */
const find = (q: string) => searchProductIds(payload, expandSynonyms(searchTerms(q), []))
/** Lugares só com o que foi digitado (um por texto), direto no SQL. */
const typed = (...texts: string[]) => texts.map((text) => ({ typed: text, synonyms: [] }))

beforeAll(async () => {
  payload = await getPayload({ config })
  ids.photo = await fakeMedia(payload, 'Foto da consulta de teste')
  const list = async (collection: 'categories' | 'orixas' | 'materials', title: string) =>
    (await payload.create({ collection, data: { title }, context })).id
  ids.category = await list('categories', `Artigos consulta ${stamp}`)
  ids.orixa = await list('orixas', `Xangô consulta ${stamp}`)
  ids.material = await list('materials', `Miçanga consulta ${stamp}`)
  ids.guia = await product('Guia de Ogum', 'guia-ogum')
  ids.iemanja = await product('Vela de Iemanjá', 'vela-iemanja')
  ids.colar = await product('Colar trançado', 'colar', { materials: [ids.material] })
  ids.vela7 = await product('Vela de 7 dias branca', 'vela-7')
  ids.vela17 = await product('Vela de 17 centímetros', 'vela-17', { orixas: [ids.orixa] })
  // "Odé" só na linha (Orixá); o outro tem "ode" dentro de palavras, nunca inteiro
  const ode = await list('orixas', `Odé consulta ${stamp}`)
  ids.ode = await product('Arco e flecha', 'arco', { orixas: [ode] })
  ids.pode = await product('Bode que pode ser modelo', 'bode')
  ids.unique = await product(`Incenso ${UNIQUE}`, 'incenso-unico')
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('searchProductIds', () => {
  test('erro de digitação: "ogun" acha a guia de Ogum', async () => {
    const found = await find('ogun')
    expect(found.has(ids.guia)).toBe(true)
    expect(found.has(ids.iemanja)).toBe(false)
  })

  test('sem acento: "iemanja" acha "Iemanjá" como palavra inteira (nota 1)', async () => {
    expect((await find('iemanja')).get(ids.iemanja)).toBe(1)
  })

  test('pedaço de palavra vale 1 pelo ILIKE: "iema" acha "iemanja", "vel" acha "vela"', async () => {
    // só pela semelhança seriam 0,8 e 0,75: o 1 prova que o `ILIKE '%…%'` está em uso
    expect((await find('iema')).get(ids.iemanja)).toBe(1)
    expect((await searchProductIds(payload, typed('vel'))).get(ids.vela7)).toBe(1)
    // digitar aos poucos (a paleta pede a partir de 2 letras): "ve" já acha "vela"
    expect((await find('ve')).get(ids.vela7)).toBe(1)
  })

  test('sinônimo acrescentado de até 3 letras só casa inteiro: "ode" (de Oxóssi) não acha "pode", "bode" nem "modelo"', async () => {
    // o grupo Oxóssi/Odé acrescenta "ode": só o produto ligado ao Orixá "Odé" (nota 1)
    const found = await searchProductIds(payload, [{ typed: 'oxossi', synonyms: ['ode'] }])
    expect(found.get(ids.ode)).toBe(1)
    expect(found.has(ids.pode)).toBe(false)
    // nem pelo ILIKE ("vel" dentro de "vela") nem pela semelhança ("odx" perto de "ode")
    expect(
      (await searchProductIds(payload, [{ typed: 'xyzw', synonyms: ['vel'] }])).has(ids.vela7),
    ).toBe(false)
    expect(
      (await searchProductIds(payload, [{ typed: 'xyzw', synonyms: ['odx'] }])).has(ids.ode),
    ).toBe(false)
    // sinônimo com 4 letras segue a regra de sempre (pedaço vale 1)
    expect(
      (await searchProductIds(payload, [{ typed: 'xyzw', synonyms: ['vela'] }])).get(ids.vela7),
    ).toBe(1)
  })

  test('o que o cliente digitou nunca perde o pedaço: "ode" digitado acha "pode" e "Odé"', async () => {
    const found = await find('ode')
    expect(found.get(ids.pode)).toBe(1)
    expect(found.get(ids.ode)).toBe(1)
  })

  test('"miçanga" acha o produto cujo material é Miçanga, sem a palavra no nome', async () => {
    const found = await find('miçanga')
    expect(found.get(ids.colar)).toBe(1)
    expect(found.has(ids.guia)).toBe(false)
  })

  test('"vela ogum" exige as duas palavras', async () => {
    const found = await find('vela ogum')
    expect(found.has(ids.guia)).toBe(false)
    expect(found.has(ids.iemanja)).toBe(false)
    expect(found.has(ids.vela7)).toBe(false)
    // as duas casam: "vela" e "iemanja"
    expect((await find('vela iemanja')).has(ids.iemanja)).toBe(true)
  })

  test('"7" acha "7 dias", e não "17" nem produto sem 7', async () => {
    const found = await find('7')
    expect(found.has(ids.vela7)).toBe(true)
    expect(found.has(ids.vela17)).toBe(false)
    expect(found.has(ids.guia)).toBe(false)
    expect(found.get(ids.vela7)).toBe(1)
  })

  test('um sinônimo do lugar basta: ["xyzw", "ogum"] acha a guia', async () => {
    expect(
      (await searchProductIds(payload, [{ typed: 'xyzw', synonyms: ['ogum'] }])).has(ids.guia),
    ).toBe(true)
  })

  test('nota: palavra inteira vale 1; com erro de digitação, entre 0,4 e 1', async () => {
    expect((await find('ogum')).get(ids.guia)).toBe(1)
    const typo = (await find('ogun')).get(ids.guia)!
    expect(typo).toBeGreaterThanOrEqual(0.4)
    expect(typo).toBeLessThan(1)
    // média dos lugares: "vela" (1) e "iemanjq" (parecida)
    const alone = (await searchProductIds(payload, typed('iemanjq'))).get(ids.iemanja)!
    expect(alone).toBeLessThan(1)
    const mixed = (await searchProductIds(payload, typed('vela', 'iemanjq'))).get(ids.iemanja)
    expect(mixed).toBeCloseTo((1 + alone) / 2, 5)
  })

  test('do mais parecido para o menos; empate pelo id', async () => {
    const found = [...(await searchProductIds(payload, typed('vela de iemanja'))).entries()]
    // "vela de iemanja" está inteira só na vela de Iemanjá; a de 7 dias só parece
    expect(found.find(([id]) => id === ids.iemanja)?.[1]).toBe(1)
    const vela7 = found.findIndex(([id]) => id === ids.vela7)
    expect(vela7).toBeGreaterThan(found.findIndex(([id]) => id === ids.iemanja))
    for (let i = 1; i < found.length; i++) {
      const [[prevId, prev], [id, score]] = [found[i - 1]!, found[i]!]
      expect(prev > score || (prev === score && prevId < id)).toBe(true)
    }
  })

  test('"%" e "_" não casam tudo', async () => {
    expect((await searchProductIds(payload, typed('%'))).size).toBe(0)
    expect((await searchProductIds(payload, typed('_'))).size).toBe(0)
    expect((await searchProductIds(payload, typed('\\'))).size).toBe(0)
    expect((await find('%')).size).toBe(0)
  })

  test('aspas, apóstrofo e emoji não dão erro', async () => {
    await expect(find(`"vela" d'água 🕯️`)).resolves.toBeInstanceOf(Map)
    await expect(
      searchProductIds(payload, typed(`'"; drop table search; --`, '🕯️')),
    ).resolves.toEqual(new Map())
  })

  test('texto de 500 caracteres não dá erro e o resultado fica limitado', async () => {
    const long = 'vela de iemanja '.repeat(40).slice(0, 500)
    expect(long).toHaveLength(500)
    const found = await find(long)
    expect(found.size).toBeLessThanOrEqual(200)
    expect(found.get(ids.iemanja)).toBe(1)
    // direto no SQL, sem o corte de `searchTerms`
    const raw = await searchProductIds(payload, typed('x'.repeat(500)))
    expect(raw).toBeInstanceOf(Map)
    expect(raw.size).toBeLessThanOrEqual(200)
  })

  test('busca vazia não vai ao banco e não acha nada', async () => {
    const execute = vi.spyOn(db().drizzle, 'execute')
    try {
      for (const slots of [
        [],
        typed(''),
        typed('', '  '),
        [{ typed: '', synonyms: [''] }],
        [{ typed: '  ', synonyms: [' ', ''] }],
      ]) {
        expect(await searchProductIds(payload, slots)).toEqual(new Map())
      }
      expect(await find('de para')).toEqual(new Map())
      expect(execute).not.toHaveBeenCalled()
    } finally {
      execute.mockRestore()
    }
  })
})

describe('suggestTerm ("Você quis dizer")', () => {
  const similarity = async (a: string, b: string) => {
    const { rows } = await db().drizzle.execute<{ value: number }>(
      sql`select word_similarity(${a}, ${b}) as value`,
    )
    return Number(rows[0]!.value)
  }

  test('erro de digitação: a palavra do índice mais parecida', async () => {
    expect(await suggestTerm(payload, [TYPO])).toBe(UNIQUE)
  })

  test('várias palavras: cada uma vira a mais parecida, na ordem digitada', async () => {
    expect(await suggestTerm(payload, [TYPO, 'iemanja'])).toBe(`${UNIQUE} iemanja`)
    expect(await suggestTerm(payload, ['iemanja', TYPO])).toBe(`iemanja ${UNIQUE}`)
  })

  test('semelhança a partir de 0,3: um pouco abaixo de 0,4 ainda sugere', async () => {
    // 3 letras do começo + 4 de outra: só os trigramas do começo casam
    const loose = `${UNIQUE.slice(0, 3)}wvwv`
    const value = await similarity(loose, UNIQUE)
    expect(value).toBeGreaterThanOrEqual(0.3)
    expect(value).toBeLessThan(0.4)
    expect(await suggestTerm(payload, [loose])).toBe(UNIQUE)
  })

  test('palavra sem nada parecido (< 0,3) → nenhuma sugestão, nem para as outras', async () => {
    const far = `${UNIQUE.slice(0, 2)}wvwvwvwvwv`
    expect(await similarity(far, UNIQUE)).toBeLessThan(0.3)
    expect(await suggestTerm(payload, [far])).toBeNull()
    expect(await suggestTerm(payload, [TYPO, far])).toBeNull()
  })

  test('número só vale inteiro: "7" fica 7; número que não está no índice não vira outro', async () => {
    expect(await suggestTerm(payload, ['7', TYPO])).toBe(`7 ${UNIQUE}`)
    // o carimbo sem o último dígito parece com o carimbo, mas não está no índice
    expect(await suggestTerm(payload, [String(stamp).slice(0, -1)])).toBeNull()
  })

  test('nunca sugere palavra vazia ("de", "da"…)', async () => {
    // "dw" parece igual com "de", "da", "dias"…: a vazia ganharia na ordem alfabética
    const suggestion = await suggestTerm(payload, ['dw'])
    expect(suggestion).not.toBeNull()
    expect(STOPWORDS.has(suggestion!)).toBe(false)
  })

  test('tudo já está no índice do jeito digitado → nada a sugerir', async () => {
    expect(await suggestTerm(payload, ['vela', UNIQUE])).toBeNull()
  })

  test('sem termos não vai ao banco', async () => {
    const execute = vi.spyOn(db().drizzle, 'execute')
    try {
      expect(await suggestTerm(payload, [])).toBeNull()
      expect(await suggestTerm(payload, ['', '  '])).toBeNull()
      expect(execute).not.toHaveBeenCalled()
    } finally {
      execute.mockRestore()
    }
  })

  test('curinga, barra, aspas, ponto e vírgula e emoji vão como parâmetro: sem erro e sem sugestão', async () => {
    // Nenhum tem trigrama (nada alfanumérico) → nenhuma palavra parecida → null.
    for (const raw of ['%', '_', '\\', "'", '"', ';', '🕯️']) {
      await expect(suggestTerm(payload, [raw]), raw).resolves.toBeNull()
    }
    // Palavra entre aspas: as aspas não quebram o SQL nem contam como letra.
    expect(await suggestTerm(payload, [`'${TYPO}'`])).toBe(UNIQUE)
    expect(await suggestTerm(payload, [`"${UNIQUE}"`])).toBe(UNIQUE)
  })
})

test('índice GIN de trigramas no texto da busca', async () => {
  const { rows } = await db().drizzle.execute<{ indexdef: string }>(
    sql`select indexdef from pg_indexes where tablename = 'search' and indexname = ${SEARCH_TEXT_INDEX}`,
  )
  expect(rows).toHaveLength(1)
  expect(rows[0]?.indexdef).toMatch(/USING gin \(search_text gin_trgm_ops\)/)
})
