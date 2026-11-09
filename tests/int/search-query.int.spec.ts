import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import type { Product } from '@/payload-types'
import config from '@/payload.config'
import { searchProductIds } from '@/lib/search/query'
import { expandSynonyms, searchTerms } from '@/lib/search/terms'
import { SEARCH_TEXT_INDEX } from '@/plugins/search'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'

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
  'photo' | 'category' | 'orixa' | 'material' | 'guia' | 'iemanja' | 'colar' | 'vela7' | 'vela17',
  number
>

const db = () => payload.db as unknown as PostgresAdapter

const product = (title: string, slug: string, data: Partial<Product> = {}) =>
  payload
    .create({
      collection: 'products',
      data: {
        title: `${title} ${stamp}`,
        slug: `${slug}-consulta-${stamp}`,
        layout: [],
        gallery: [{ image: ids.photo }],
        categories: [ids.category],
        priceInBRLEnabled: true,
        priceInBRL: 2990,
        inventory: 3,
        _status: 'published',
        ...data,
      },
      context,
    })
    .then((doc) => doc.id)

/** Como a loja vai chamar: o que o cliente digitou, sem grupos de sinônimos. */
const find = (q: string) => searchProductIds(payload, expandSynonyms(searchTerms(q), []))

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
    expect((await searchProductIds(payload, [['vel']])).get(ids.vela7)).toBe(1)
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
    expect((await searchProductIds(payload, [['xyzw', 'ogum']])).has(ids.guia)).toBe(true)
  })

  test('nota: palavra inteira vale 1; com erro de digitação, entre 0,4 e 1', async () => {
    expect((await find('ogum')).get(ids.guia)).toBe(1)
    const typo = (await find('ogun')).get(ids.guia)!
    expect(typo).toBeGreaterThanOrEqual(0.4)
    expect(typo).toBeLessThan(1)
    // média dos lugares: "vela" (1) e "iemanjq" (parecida)
    const alone = (await searchProductIds(payload, [['iemanjq']])).get(ids.iemanja)!
    expect(alone).toBeLessThan(1)
    const mixed = (await searchProductIds(payload, [['vela'], ['iemanjq']])).get(ids.iemanja)
    expect(mixed).toBeCloseTo((1 + alone) / 2, 5)
  })

  test('do mais parecido para o menos; empate pelo id', async () => {
    const found = [...(await searchProductIds(payload, [['vela de iemanja']])).entries()]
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
    expect((await searchProductIds(payload, [['%']])).size).toBe(0)
    expect((await searchProductIds(payload, [['_']])).size).toBe(0)
    expect((await searchProductIds(payload, [['\\']])).size).toBe(0)
    expect((await find('%')).size).toBe(0)
  })

  test('aspas, apóstrofo e emoji não dão erro', async () => {
    await expect(find(`"vela" d'água 🕯️`)).resolves.toBeInstanceOf(Map)
    await expect(
      searchProductIds(payload, [[`'"; drop table search; --`], ['🕯️']]),
    ).resolves.toEqual(new Map())
  })

  test('texto de 500 caracteres não dá erro e o resultado fica limitado', async () => {
    const long = 'vela de iemanja '.repeat(40).slice(0, 500)
    expect(long).toHaveLength(500)
    const found = await find(long)
    expect(found.size).toBeLessThanOrEqual(200)
    expect(found.get(ids.iemanja)).toBe(1)
    // direto no SQL, sem o corte de `searchTerms`
    const raw = await searchProductIds(payload, [['x'.repeat(500)]])
    expect(raw).toBeInstanceOf(Map)
    expect(raw.size).toBeLessThanOrEqual(200)
  })

  test('busca vazia não vai ao banco e não acha nada', async () => {
    const execute = vi.spyOn(db().drizzle, 'execute')
    try {
      for (const slots of [[], [[]], [[], []], [['']], [['  ']]]) {
        expect(await searchProductIds(payload, slots)).toEqual(new Map())
      }
      expect(await find('de para')).toEqual(new Map())
      expect(execute).not.toHaveBeenCalled()
    } finally {
      execute.mockRestore()
    }
  })
})

test('índice GIN de trigramas no texto da busca', async () => {
  const { rows } = await db().drizzle.execute<{ indexdef: string }>(
    sql`select indexdef from pg_indexes where tablename = 'search' and indexname = ${SEARCH_TEXT_INDEX}`,
  )
  expect(rows).toHaveLength(1)
  expect(rows[0]?.indexdef).toMatch(/USING gin \(search_text gin_trgm_ops\)/)
})
