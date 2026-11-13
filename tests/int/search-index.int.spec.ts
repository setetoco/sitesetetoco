import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import type { Product } from '@/payload-types'
import config from '@/payload.config'
import { normalizePhrase } from '@/lib/search/terms'
import { buildSearchText } from '@/plugins/search'

import { backfillSearchIndex } from '../../scripts/backfill-search-index'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 7B, tarefa 19: o índice de busca (coleção `search`, plugin de busca do
 * Payload) guarda o produto publicado com nome, SKU, categorias, Orixás,
 * finalidades e materiais em `searchText`, já normalizado (`normalizePhrase`:
 * minúsculas, sem acento, pontuação vira espaço). Rascunho sai do índice; renomear
 * um Orixá reindexa os produtos dele. No banco de teste, com o carimbo do teste.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
const ids = {} as Record<'category' | 'orixa' | 'purpose' | 'material' | 'photo', number>

const product = (slug: string, data: Partial<Product> = {}) =>
  payload
    .create({
      collection: 'products',
      data: {
        title: `Guia ${slug} ${stamp}`,
        slug: `${slug}-indice-${stamp}`,
        ...shippingData(),
        sku: `IDX-${slug}-${stamp}`,
        gallery: [{ image: ids.photo }],
        categories: [ids.category],
        orixas: [ids.orixa],
        purposes: [ids.purpose],
        materials: [ids.material],
        priceInBRLEnabled: true,
        priceInBRL: 2990,
        inventory: 3,
        _status: 'published',
        ...data,
      },
      context,
    })
    .then((doc) => doc.id)

/** Linhas do índice deste produto (por baixo do acesso: `searchText` é só do admin). */
const indexOf = async (id: number) =>
  (
    await payload.find({
      collection: 'search',
      where: {
        and: [{ 'doc.relationTo': { equals: 'products' } }, { 'doc.value': { equals: id } }],
      },
      depth: 0,
      pagination: false,
    })
  ).docs

beforeAll(async () => {
  payload = await getPayload({ config })
  ids.photo = await fakeMedia(payload, 'Foto do índice de teste')
  const list = async (
    collection: 'categories' | 'orixas' | 'purposes' | 'materials',
    title: string,
  ) => (await payload.create({ collection, data: { title }, context })).id
  ids.category = await list('categories', `Guias de teste ${stamp}`)
  ids.orixa = await list('orixas', `Ogum de teste ${stamp}`)
  ids.purpose = await list('purposes', `Proteção de teste ${stamp}`)
  ids.material = await list('materials', `Miçanga de teste ${stamp}`)
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('buildSearchText', () => {
  test('junta nome, SKU, categorias, Orixás, finalidades e materiais, normalizado como a consulta', () => {
    const text = buildSearchText({
      title: 'Guia de contas',
      sku: 'GUIA-01',
      categories: [{ title: 'Guias' }],
      orixas: [{ title: 'Ogum' }],
      purposes: [{ title: 'Proteção' }],
      materials: [{ title: 'Miçanga' }],
    } as unknown as Product)
    expect(text).toBe('guia de contas guia 01 guias ogum protecao micanga')
  })

  test('sem SKU nem listas, e com id não populado: só o nome', () => {
    expect(buildSearchText({ title: 'Vela', sku: null, orixas: [7] } as unknown as Product)).toBe(
      'vela',
    )
  })
})

describe('coleção search', () => {
  test('produto publicado entra no índice com o cadastro inteiro', async () => {
    const id = await product('publicado')
    const [entry, ...rest] = await indexOf(id)
    expect(rest).toEqual([])
    expect(entry?.title).toBe(`Guia publicado ${stamp}`)
    for (const part of [
      `Guia publicado ${stamp}`,
      `IDX-publicado-${stamp}`,
      `Guias de teste ${stamp}`,
      `Ogum de teste ${stamp}`,
      `Proteção de teste ${stamp}`,
      `Miçanga de teste ${stamp}`,
    ]) {
      expect(entry?.searchText).toContain(normalizePhrase(part))
    }
  })

  test('rascunho não entra; despublicar tira do índice', async () => {
    const draft = await product('rascunho', { _status: 'draft' })
    expect(await indexOf(draft)).toEqual([])

    const id = await product('despublicado')
    expect(await indexOf(id)).toHaveLength(1)
    await payload.update({ collection: 'products', id, data: { _status: 'draft' }, context })
    expect(await indexOf(id)).toEqual([])
  })

  test('apagar ou mandar para a lixeira tira do índice', async () => {
    const deleted = await product('apagado')
    expect(await indexOf(deleted)).toHaveLength(1)
    await payload.delete({ collection: 'products', id: deleted, context })
    expect(await indexOf(deleted)).toEqual([])

    const trashed = await product('lixeira')
    await payload.update({
      collection: 'products',
      id: trashed,
      data: { deletedAt: new Date().toISOString() },
      context,
    })
    expect(await indexOf(trashed)).toEqual([])
    // a limpeza do fim (tests/helpers/cleanup.ts) não alcança a lixeira: sai aqui
    await payload.delete({ collection: 'products', id: trashed, trash: true, context })
  })

  test('renomear o Orixá muda o searchText dos produtos ligados', async () => {
    const id = await product('renomeado')
    await payload.update({
      collection: 'orixas',
      id: ids.orixa,
      data: { title: `Ogum Megê ${stamp}` },
      context,
    })
    const [entry] = await indexOf(id)
    expect(entry?.searchText).toContain(`ogum mege ${stamp}`)
    expect(entry?.searchText).not.toContain(`ogum de teste ${stamp}`)
  })

  test('renomear material, finalidade e categoria também reindexa', async () => {
    const id = await product('listas')
    for (const [collection, key, title] of [
      ['materials', 'material', `Cristal novo ${stamp}`],
      ['purposes', 'purpose', `Limpeza nova ${stamp}`],
      ['categories', 'category', `Fios novos ${stamp}`],
    ] as const) {
      await payload.update({ collection, id: ids[key], data: { title }, context })
      expect((await indexOf(id))[0]?.searchText).toContain(normalizePhrase(title))
    }
  })

  test('apagar categoria, Orixá, finalidade ou material tira o nome do searchText dos produtos ligados', async () => {
    for (const list of ['categories', 'orixas', 'purposes', 'materials'] as const) {
      const title = `Apagar ${list} ${stamp}`
      const extra = (await payload.create({ collection: list, data: { title }, context })).id
      const id = await product(`sem-${list}`, { [list]: [extra] } as Partial<Product>)
      expect((await indexOf(id))[0]?.searchText).toContain(normalizePhrase(title))

      await payload.delete({ collection: list, id: extra, context })

      // o banco desfaz o vínculo ao apagar a lista (ON DELETE CASCADE em products_rels)...
      const after = await payload.findByID({ collection: 'products', id, depth: 0 })
      expect(after[list]).toEqual([])
      // ...e o índice acompanha, sem perder o resto do texto
      const [entry, ...rest] = await indexOf(id)
      expect(rest).toEqual([])
      expect(entry?.searchText).not.toContain(normalizePhrase(title))
      expect(entry?.searchText).toContain(`guia sem ${list} ${stamp}`)
    }
  })

  test('se a leitura do produto para o texto falhar, salvar o produto não falha e o texto anterior fica', async () => {
    const id = await product('leitura-falha')
    const [before] = await indexOf(id)
    expect(before?.searchText).toContain(`guia leitura falha ${stamp}`)

    // só a leitura do `beforeSync` (`productForSearch`: a única com `trash: true`) falha
    const original = payload.findByID.bind(payload)
    const findByID = vi.spyOn(payload, 'findByID').mockImplementation(((
      args: Parameters<Payload['findByID']>[0],
    ) => {
      if (args.collection === 'products' && args.trash === true) {
        throw new Error(`leitura do produto falhou ${stamp}`)
      }
      return original(args)
    }) as Payload['findByID'])
    const log = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    try {
      const title = `Guia leitura-falha renomeada ${stamp}`
      const saved = await payload.update({ collection: 'products', id, data: { title }, context })
      expect(saved.title).toBe(title)
      expect(findByID).toHaveBeenCalled()
      expect(log).toHaveBeenCalled()

      // o índice segue o nome; o texto velho fica (não é apagado)
      const [entry, ...rest] = await indexOf(id)
      expect(rest).toEqual([])
      expect(entry?.title).toBe(title)
      expect(entry?.searchText).toBe(before?.searchText)
    } finally {
      findByID.mockRestore()
      log.mockRestore()
    }
  })

  test('o público lê nome e produto; o searchText não', async () => {
    const id = await product('publico')
    const { docs } = await payload.find({
      collection: 'search',
      where: { 'doc.value': { equals: id } },
      depth: 0,
      overrideAccess: false,
    })
    expect(docs).toHaveLength(1)
    expect(docs[0]?.title).toBe(`Guia publico ${stamp}`)
    expect(docs[0]?.doc).toEqual({ relationTo: 'products', value: id })
    expect(docs[0]).not.toHaveProperty('searchText')
    expect(docs[0]).not.toHaveProperty('priority')
  })

  test('ninguém cria, muda nem apaga linha do índice pelo painel ou pela API, nem o admin', async () => {
    const access = payload.collections.search.config.access
    const req = { user: { collection: 'users', roles: ['admin'] } } as never
    expect(await access.create({ req })).toBe(false)
    expect(await access.update({ req })).toBe(false)
    expect(await access.delete({ req })).toBe(false)
  })
})

describe('backfill do índice (scripts/backfill-search-index.ts)', () => {
  test('publicado sem linha ganha a dela; texto velho é refeito; rascunho fica de fora; rodar de novo não repete', async () => {
    // como um produto de antes do plugin: a linha sai direto do banco, sem hooks
    const missing = await product('sem-linha')
    const [row] = await indexOf(missing)
    await payload.db.deleteOne({ collection: 'search', where: { id: { equals: row?.id } } })
    expect(await indexOf(missing)).toEqual([])

    const stale = await product('texto-velho')
    const [staleRow] = await indexOf(stale)
    await payload.db.updateOne({
      collection: 'search',
      id: staleRow!.id,
      data: { searchText: 'velho' },
    })

    const draft = await product('rascunho-backfill', { _status: 'draft' })

    const first = await backfillSearchIndex(payload)
    expect(first.created).toBeGreaterThanOrEqual(1)
    expect(first.updated).toBeGreaterThanOrEqual(1)
    const [entry, ...rest] = await indexOf(missing)
    expect(rest).toEqual([])
    expect(entry?.title).toBe(`Guia sem-linha ${stamp}`)
    // o material tem o nome atual (os testes de renomear já mexeram nele)
    const material = await payload.findByID({ collection: 'materials', id: ids.material, depth: 0 })
    for (const part of [`IDX-sem-linha-${stamp}`, material.title]) {
      expect(entry?.searchText).toContain(normalizePhrase(part))
    }
    expect((await indexOf(stale))[0]?.searchText).toContain(`idx texto velho ${stamp}`)
    expect(await indexOf(draft)).toEqual([])

    // Rodar de novo não mexe nas linhas deste teste (outros arquivos rodam junto no mesmo
    // banco: a contagem geral pode não ser zero, então a prova é por produto).
    const before = [await indexOf(missing), await indexOf(stale)]
    await backfillSearchIndex(payload)
    expect(await indexOf(missing)).toHaveLength(1)
    expect([await indexOf(missing), await indexOf(stale)]).toEqual(before)
    expect(await indexOf(draft)).toEqual([])
  })
})

test('só a extensão pg_trgm é pedida (a normalização é no JS, sem unaccent) e está ligada no banco', async () => {
  const adapter = payload.db as unknown as PostgresAdapter
  // O adaptador roda `CREATE EXTENSION IF NOT EXISTS` de cada uma ao conectar: uma dependência
  // a menos para a permissão do Neon de produção.
  expect(adapter.extensions).toEqual({ pg_trgm: true })
  const { rows } = await adapter.drizzle.execute<{ extname: string }>(
    sql`select extname from pg_extension`,
  )
  expect(rows.map((row) => row.extname)).toContain('pg_trgm')
})
