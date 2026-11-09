import { describe, expect, test } from 'vitest'

import type { CatalogQuery, SortKey } from '@/lib/catalog/params'
import { PAGE_SIZE, runCatalogQuery, type CatalogResult } from '@/lib/catalog/query'
import { priceRanges } from '@/lib/catalog/settings'
import type { CatalogData, CatalogItem, FacetKey } from '@/lib/catalog/types'

/**
 * Etapa 7, tarefa 8: filtro, contagens das facetas, ordenação e paginação,
 * puro (roda no servidor e na gaveta do celular). OU dentro do grupo, E entre
 * grupos; cada grupo conta com os outros filtros aplicados.
 */

const ranges = priceRanges([50, 100, 200]) // ate-50, 50-100, 100-200, 200-mais

const lists: CatalogData['lists'] = {
  categoria: [
    { slug: 'velas', title: 'Velas' },
    { slug: 'guias', title: 'Guias' },
    { slug: 'ervas', title: 'Ervas' }, // sem produto
  ],
  linha: [
    { slug: 'ogum', title: 'Ogum' },
    { slug: 'oxum', title: 'Oxum' },
    { slug: 'iemanja', title: 'Iemanjá' },
    { slug: 'exu', title: 'Exu' }, // sem produto
  ],
  finalidade: [
    { slug: 'protecao', title: 'Proteção' },
    { slug: 'amor', title: 'Amor' },
  ],
  material: [{ slug: 'cera', title: 'Cera' }], // só em velas
}

const D1 = '2026-01-01T00:00:00.000Z'
const D2 = '2026-02-01T00:00:00.000Z'
const D3 = '2026-03-01T00:00:00.000Z'

type Row = [
  id: number,
  categoria: string[],
  linha: string[],
  finalidade: string[],
  material: string[],
  cents: number,
  inStock: boolean,
  createdAt: string,
]

/** Esgotados: 4, 8 e 14. O 18 tem variações. */
const rows: Row[] = [
  [1, ['velas'], ['ogum'], ['protecao'], ['cera'], 4999, true, D1],
  [2, ['velas'], ['ogum'], [], ['cera'], 5000, true, D2],
  [3, ['velas'], ['oxum'], ['amor'], ['cera'], 5000, true, D1],
  [4, ['velas'], ['oxum'], [], [], 12000, false, D3],
  [5, ['velas'], ['iemanja'], ['protecao'], [], 3000, true, D2],
  [6, ['velas'], ['ogum', 'oxum'], ['protecao'], [], 25000, true, D1],
  [7, ['velas'], [], [], [], 5000, true, D1],
  [8, ['velas'], ['ogum'], ['amor'], ['cera'], 5000, false, D2],
  [9, ['velas'], ['iemanja'], [], [], 9999, true, D3],
  [10, ['velas'], [], ['protecao'], [], 10000, true, D1],
  [11, ['guias'], ['ogum'], ['protecao'], [], 3000, true, D1],
  [12, ['guias'], ['oxum'], [], [], 3000, true, D1],
  [13, ['guias'], ['ogum'], ['amor'], [], 3000, true, D1],
  [14, ['guias'], ['iemanja'], [], [], 3000, false, D1],
  [15, ['guias'], ['ogum'], [], [], 3000, true, D1],
  [16, ['guias'], [], [], [], 3000, true, D1],
  [17, ['guias'], ['oxum'], ['protecao'], [], 3000, true, D1],
  [18, ['guias'], ['ogum'], [], [], 3000, true, D1],
  [19, ['velas', 'guias'], ['ogum'], [], [], 3000, true, D1],
  [20, [], [], [], [], 20000, true, D3],
]

const items: CatalogItem[] = rows.map(
  ([id, categoria, linha, finalidade, material, cents, inStock, createdAt]) => ({
    id,
    slug: `produto-${id}`,
    title: `Produto ${id}`,
    cents,
    hasVariants: id === 18,
    inStock,
    createdAt,
    terms: { categoria, linha, finalidade, material },
  }),
)
const data: CatalogData = { items, lists }

const empty: CatalogQuery = {
  linha: [],
  finalidade: [],
  material: [],
  categoria: [],
  preco: null,
  emEstoque: false,
  ordem: 'relevancia',
  pagina: 1,
  q: null,
}

type Opts = Omit<Parameters<typeof runCatalogQuery>[2], 'ranges'>
const run = (query: Partial<CatalogQuery> = {}, opts: Opts = {}, source: CatalogData = data) =>
  runCatalogQuery(source, { ...empty, ...query }, { ranges, ...opts })

const ids = (result: CatalogResult) => result.items.map(({ id }) => id)
const group = (result: CatalogResult, key: FacetKey) => result.groups.find((g) => g.key === key)
/** `slug: contagem` de um grupo, para comparar de uma vez. */
const counts = (result: CatalogResult, key: FacetKey) =>
  Object.fromEntries((group(result, key)?.options ?? []).map(({ slug, count }) => [slug, count]))
const option = (result: CatalogResult, key: FacetKey, slug: string) =>
  group(result, key)?.options.find((o) => o.slug === slug)
const price = (result: CatalogResult, id: string) => result.prices.find((p) => p.id === id)

/** Todas as páginas em sequência (o catálogo vem do cache em qualquer ordem). */
function allPages(query: Partial<CatalogQuery>, shuffle = false): number[] {
  const out: number[] = []
  const pageCount = run(query).pageCount
  for (let pagina = 1; pagina <= pageCount; pagina++) {
    const order = shuffle && pagina % 2 === 0 ? [...items].reverse() : items
    out.push(...ids(run({ ...query, pagina }, {}, { items: order, lists })))
  }
  return out
}

describe('runCatalogQuery: filtros', () => {
  test('sem filtro → todos os produtos', () => {
    const result = run()
    expect(result.total).toBe(20)
    expect(PAGE_SIZE).toBe(12)
    expect(result.items).toHaveLength(12)
  })

  test('OU dentro do grupo, E entre grupos', () => {
    const base = { categoria: 'guias' }
    expect(ids(run({ linha: ['ogum', 'oxum'] }, { base }))).toEqual([11, 12, 13, 15, 17, 18, 19])
    expect(ids(run({ linha: ['ogum', 'oxum'], finalidade: ['protecao'] }, { base }))).toEqual([
      11, 17,
    ])
    expect(run({ categoria: ['velas', 'guias'] }).total).toBe(19)
  })

  test('preço: máximo incluído, mínimo excluído (R$ 50,00 em ate-50, R$ 50,01 em 50-100)', () => {
    // id = preço em centavos, para ler o limite direto no resultado.
    const source: CatalogData = {
      items: [1, 5000, 5001, 10000, 10001, 20000, 20001].map((cents) => ({
        ...items[0],
        id: cents,
        cents,
      })),
      lists,
    }
    const inRange = (preco: string) => ids(run({ preco }, {}, source)).sort((a, b) => a - b)
    expect(inRange('ate-50')).toEqual([1, 5000])
    expect(inRange('50-100')).toEqual([5001, 10000])
    expect(inRange('100-200')).toEqual([10001, 20000])
    expect(inRange('200-mais')).toEqual([20001])
  })

  test('em estoque tira os esgotados', () => {
    const result = run({ emEstoque: true })
    expect(result.total).toBe(17)
    expect(allPages({ emEstoque: true })).not.toContain(4)
  })

  test('a busca ainda não filtra aqui: `q` é ignorado', () => {
    expect(run({ q: 'vela' }).total).toBe(20)
  })
})

describe('runCatalogQuery: base', () => {
  test('página da categoria: só os produtos dela, sem o grupo Categoria', () => {
    const result = run({}, { base: { categoria: 'guias' } })
    expect(result.total).toBe(9)
    expect(result.groups.map(({ key }) => key)).toEqual(['linha', 'finalidade'])
  })

  test('com relevância: só os ids da busca', () => {
    const relevance = new Map([
      [3, 0.9],
      [13, 0.2],
    ])
    expect(ids(run({}, { relevance }))).toEqual([3, 13])
    expect(ids(run({}, { relevance, base: { categoria: 'guias' } }))).toEqual([13])
    expect(counts(run({}, { relevance }), 'categoria')).toEqual({ velas: 1, guias: 1 })
    expect(group(run({}, { relevance }), 'material')?.options).toEqual([
      { slug: 'cera', title: 'Cera', count: 1, checked: false, disabled: false },
    ])
  })
})

describe('runCatalogQuery: facetas', () => {
  test('grupos na ordem Categoria, Linha, Finalidade, Material, opções na ordem do cadastro', () => {
    const result = run()
    expect(result.groups.map(({ key, legend }) => [key, legend])).toEqual([
      ['categoria', 'Categoria'],
      ['linha', 'Linha'],
      ['finalidade', 'Finalidade'],
      ['material', 'Material'],
    ])
    expect(option(result, 'linha', 'iemanja')).toEqual({
      slug: 'iemanja',
      title: 'Iemanjá',
      count: 3,
      checked: false,
      disabled: false,
    })
  })

  test('opção sem produto na base não aparece; grupo sem nenhuma opção some', () => {
    const shop = run()
    expect(counts(shop, 'categoria')).toEqual({ velas: 11, guias: 9 })
    expect(counts(shop, 'linha')).toEqual({ ogum: 9, oxum: 5, iemanja: 3 })
    const guias = run({}, { base: { categoria: 'guias' } })
    expect(group(guias, 'material')).toBeUndefined()
  })

  test('opção marcada pela URL sem produto na base continua no grupo, para poder desmarcar', () => {
    // Guias não tem Material; `?material=cera` filtra tudo e o grupo precisa aparecer.
    const guias = run({ material: ['cera'] }, { base: { categoria: 'guias' } })
    expect(guias.total).toBe(0)
    expect(group(guias, 'material')?.options).toEqual([
      { slug: 'cera', title: 'Cera', count: 0, checked: true, disabled: false },
    ])
    // Na loja toda: Exu (marcada, sem produto) aparece; Ervas (não marcada) continua fora.
    const shop = run({ linha: ['exu'] })
    expect(shop.total).toBe(0)
    expect(option(shop, 'linha', 'exu')).toEqual({
      slug: 'exu',
      title: 'Exu',
      count: 0,
      checked: true,
      disabled: false,
    })
    expect(counts(shop, 'categoria')).toEqual({ velas: 0, guias: 0 })
  })

  test('a base é antes dos filtros: grupo zerado pelos filtros continua', () => {
    const result = run({ linha: ['iemanja'] })
    expect(result.total).toBe(3)
    expect(option(result, 'material', 'cera')).toMatchObject({ count: 0, disabled: true })
  })

  test('cada grupo conta com os outros filtros, nunca com o próprio', () => {
    const result = run({ linha: ['ogum'], finalidade: ['protecao'] })
    expect(result.total).toBe(3)
    expect(counts(result, 'linha')).toEqual({ ogum: 3, oxum: 2, iemanja: 1 })
    expect(counts(result, 'finalidade')).toEqual({ protecao: 3, amor: 2 })
    expect(option(result, 'linha', 'ogum')?.checked).toBe(true)
    expect(option(result, 'linha', 'oxum')?.checked).toBe(false)
  })

  test('opção que daria zero fica desabilitada', () => {
    const result = run({ linha: ['iemanja'] })
    expect(option(result, 'finalidade', 'protecao')).toMatchObject({ count: 1, disabled: false })
    expect(option(result, 'finalidade', 'amor')).toMatchObject({
      count: 0,
      checked: false,
      disabled: true,
    })
    expect(counts(result, 'categoria')).toEqual({ velas: 2, guias: 1 })
  })

  test('opção marcada nunca fica desabilitada, mesmo com zero', () => {
    const result = run({ linha: ['iemanja'], finalidade: ['amor'] })
    expect(result.total).toBe(0)
    expect(option(result, 'finalidade', 'amor')).toMatchObject({
      count: 0,
      checked: true,
      disabled: false,
    })
    expect(option(result, 'linha', 'iemanja')).toMatchObject({
      count: 0,
      checked: true,
      disabled: false,
    })
    expect(counts(result, 'linha')).toEqual({ ogum: 2, oxum: 1, iemanja: 0 })
  })

  test('produto com variação conta 1 vez', () => {
    const result = run({}, { base: { categoria: 'guias' } })
    expect(counts(result, 'linha')).toEqual({ ogum: 5, oxum: 2, iemanja: 1 })
  })

  test('faixas de preço contam com todos os filtros menos o preço', () => {
    const all = run()
    expect(all.prices.map(({ id, count }) => [id, count])).toEqual([
      ['ate-50', 15],
      ['50-100', 2],
      ['100-200', 2],
      ['200-mais', 1],
    ])
    const result = run({ preco: 'ate-50', emEstoque: true })
    expect(result.prices.map(({ id, count, checked }) => [id, count, checked])).toEqual([
      ['ate-50', 13, true],
      ['50-100', 2, false],
      ['100-200', 1, false],
      ['200-mais', 1, false],
    ])
    expect(price(result, 'ate-50')).toMatchObject(ranges[0])

    const iemanja = run({ linha: ['iemanja'] })
    expect(price(iemanja, '100-200')).toMatchObject({ count: 0, disabled: true })
    expect(price(run({ linha: ['iemanja'], preco: '100-200' }), '100-200')).toMatchObject({
      count: 0,
      checked: true,
      disabled: false,
    })
  })

  test('faixa de preço sem produto na base some; a marcada fica', () => {
    // Guias: tudo R$ 30 → só "até R$ 50".
    const base = { categoria: 'guias' }
    expect(run({}, { base }).prices.map(({ id }) => id)).toEqual(['ate-50'])
    // Marcada pela URL sem produto na base: fica, com zero e habilitada.
    const checked = run({ preco: '50-100' }, { base })
    expect(checked.total).toBe(0)
    expect(
      checked.prices.map(({ id, count, checked, disabled }) => [id, count, checked, disabled]),
    ).toEqual([
      ['ate-50', 9, false, false],
      ['50-100', 0, true, false],
    ])
    // Zerada só pelos filtros (não pela base) continua, desabilitada.
    expect(run({ linha: ['iemanja'] }).prices.map(({ id }) => id)).toEqual(
      ranges.map(({ id }) => id),
    )
  })

  test('em estoque conta com todos os filtros menos ele', () => {
    expect(run().inStock).toEqual({ count: 17, checked: false, disabled: false })
    expect(run({ emEstoque: true, linha: ['iemanja'] }).inStock).toEqual({
      count: 2,
      checked: true,
      disabled: false,
    })
    // Só o 4 (esgotado) é Oxum entre R$ 100 e R$ 200.
    expect(run({ linha: ['oxum'], preco: '100-200' }).inStock).toEqual({
      count: 0,
      checked: false,
      disabled: true,
    })
    expect(run({ linha: ['oxum'], preco: '100-200', emEstoque: true }).inStock).toEqual({
      count: 0,
      checked: true,
      disabled: false,
    })
  })
})

describe('runCatalogQuery: ordenação', () => {
  test('relevância sem busca: mais novos primeiro, esgotados no fim, desempate por id', () => {
    expect(allPages({})).toEqual([
      9, 20, 2, 5, 1, 3, 6, 7, 10, 11, 12, 13, 15, 16, 17, 18, 19, 4, 8, 14,
    ])
  })

  test('menor preço: esgotados no fim, desempate por id', () => {
    expect(allPages({ ordem: 'menor-preco' })).toEqual([
      5, 11, 12, 13, 15, 16, 17, 18, 19, 1, 2, 3, 7, 9, 10, 20, 6, 14, 8, 4,
    ])
  })

  test('maior preço: esgotados no fim, desempate por id', () => {
    expect(allPages({ ordem: 'maior-preco' })).toEqual([
      6, 20, 10, 9, 2, 3, 7, 1, 5, 11, 12, 13, 15, 16, 17, 18, 19, 4, 8, 14,
    ])
  })

  test('relevância com busca: mais parecido primeiro, depois disponíveis antes de esgotados, depois id', () => {
    // O 4 (esgotado) é o mais parecido: fica no topo. Nota igual (1, 2, 9) → por id, não por data.
    const relevance = new Map([
      [4, 1.0],
      [3, 0.9],
      [1, 0.5],
      [2, 0.5],
      [9, 0.5],
      [13, 0.2],
    ])
    expect(ids(run({}, { relevance }))).toEqual([4, 3, 1, 2, 9, 13])
    // Notas iguais → o disponível (9) antes dos esgotados (4, 8), mesmo com id maior; entre esgotados, por id.
    const tied = new Map([
      [8, 1],
      [4, 1],
      [9, 1],
    ])
    expect(ids(run({}, { relevance: tied }))).toEqual([9, 4, 8])
    // Notas iguais e todos disponíveis → por id.
    const equal = new Map([
      [13, 1],
      [11, 1],
      [12, 1],
    ])
    expect(ids(run({}, { relevance: equal }))).toEqual([11, 12, 13])
  })

  test('busca com outra ordenação: esgotado continua no fim, mesmo sendo o mais parecido', () => {
    const relevance = new Map([
      [4, 1.0],
      [6, 0.5],
    ])
    // 4 custa R$ 120 e 6 R$ 250, mas o 4 está esgotado.
    expect(ids(run({ ordem: 'menor-preco' }, { relevance }))).toEqual([6, 4])
    expect(ids(run({ ordem: 'maior-preco' }, { relevance }))).toEqual([6, 4])
  })

  test.each<SortKey>(['relevancia', 'menor-preco', 'maior-preco'])(
    'empates em %s: percorrer as páginas dá cada id 1 vez, mesmo com o cache em outra ordem',
    (ordem) => {
      const seen = allPages({ ordem }, true)
      expect(seen).toHaveLength(20)
      expect([...seen].sort((a, b) => a - b)).toEqual(items.map(({ id }) => id))
    },
  )
})

describe('runCatalogQuery: paginação', () => {
  test('12 por página; a última tem o resto', () => {
    const second = run({ pagina: 2 })
    expect(second).toMatchObject({ total: 20, page: 2, pageCount: 2, outOfRange: false })
    expect(second.items).toHaveLength(8)
  })

  test('pagina 3 de 2 → fora do intervalo, sem itens', () => {
    const result = run({ pagina: 3 })
    expect(result).toMatchObject({ total: 20, page: 3, pageCount: 2, outOfRange: true, items: [] })
  })

  test('sem resultado na página 1: 1 página, dentro do intervalo (vazio com saída)', () => {
    const result = run({ linha: ['exu'], pagina: 1 })
    expect(result).toMatchObject({ total: 0, page: 1, pageCount: 1, outOfRange: false, items: [] })
  })

  test('sem resultado e pedindo a página 3: fora do intervalo (404), não o vazio', () => {
    const result = run({ linha: ['exu'], pagina: 3 })
    expect(result).toMatchObject({ total: 0, page: 3, pageCount: 1, outOfRange: true, items: [] })
  })

  test('página menor que 1 vira 1', () => {
    expect(run({ pagina: 0 }).page).toBe(1)
    expect(ids(run({ pagina: 0 }))).toEqual(ids(run()))
  })
})
