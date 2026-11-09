import { describe, expect, test } from 'vitest'

import {
  catalogHref,
  isFiltered,
  parseCatalogParams,
  type CatalogQuery,
} from '@/lib/catalog/params'
import { priceRanges } from '@/lib/catalog/settings'
import { MAX_QUERY_CHARS } from '@/lib/search/terms'
import type { CatalogData } from '@/lib/catalog/types'

/**
 * Etapa 7, tarefa 7: o endereço é a fonte da verdade do catálogo. Filtros,
 * ordem e página vão na query string (link do WhatsApp e botão Voltar
 * funcionam). Valor desconhecido é ignorado, nunca quebra a página.
 */

const lists: CatalogData['lists'] = {
  linha: [
    { slug: 'ogum', title: 'Ogum' },
    { slug: 'oxum', title: 'Oxum' },
    { slug: 'iemanja', title: 'Iemanjá' },
  ],
  finalidade: [{ slug: 'protecao', title: 'Proteção' }],
  material: [{ slug: 'cera', title: 'Cera' }],
  categoria: [
    { slug: 'velas', title: 'Velas' },
    { slug: 'guias', title: 'Guias' },
  ],
}
const ctx = { lists, ranges: priceRanges([50, 100, 200]), allowCategory: true }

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

/** Query string → o objeto que o Next entrega em `searchParams` (repetido vira lista). */
function toParams(search: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  for (const [key, value] of new URLSearchParams(search)) {
    const prev = out[key]
    out[key] = prev === undefined ? value : [...(Array.isArray(prev) ? prev : [prev]), value]
  }
  return out
}
const parse = (search: string, overrides: Partial<typeof ctx> = {}) =>
  parseCatalogParams(toParams(search), { ...ctx, ...overrides })

describe('parseCatalogParams', () => {
  test('sem parâmetros → tudo no padrão', () => {
    expect(parse('')).toEqual(empty)
    expect(parseCatalogParams({}, ctx)).toEqual(empty)
  })

  test('lê todos os parâmetros válidos', () => {
    expect(
      parse(
        'q=vela&categoria=velas&linha=ogum&finalidade=protecao&material=cera&preco=50-100&disp=em-estoque&ordem=menor-preco&pagina=3',
      ),
    ).toEqual({
      linha: ['ogum'],
      finalidade: ['protecao'],
      material: ['cera'],
      categoria: ['velas'],
      preco: '50-100',
      emEstoque: true,
      ordem: 'menor-preco',
      pagina: 3,
      q: 'vela',
    })
  })

  test('parâmetro repetido = várias opções (formato nativo do formulário GET)', () => {
    expect(parse('linha=ogum&linha=oxum').linha).toEqual(['ogum', 'oxum'])
  })

  test('opções na ordem do cadastro, sem repetir', () => {
    expect(parse('linha=iemanja&linha=ogum').linha).toEqual(['ogum', 'iemanja'])
    expect(parse('linha=ogum&linha=ogum').linha).toEqual(['ogum'])
  })

  test('vírgula não separa opções: "ogum,oxum" é um slug desconhecido', () => {
    expect(parse('linha=ogum,oxum').linha).toEqual([])
  })

  test('slug desconhecido é ignorado e os conhecidos ficam', () => {
    expect(parse('linha=xango&linha=oxum&material=ferro').linha).toEqual(['oxum'])
    expect(parse('material=ferro').material).toEqual([])
  })

  test('slug em maiúsculas é desconhecido (slugs são minúsculos)', () => {
    expect(parse('linha=OGUM').linha).toEqual([])
  })

  test('categoria só onde é permitida (/shop)', () => {
    expect(parse('categoria=velas', { allowCategory: false }).categoria).toEqual([])
    expect(parse('categoria=velas&categoria=pedras').categoria).toEqual(['velas'])
  })

  test('preco: só uma faixa existente', () => {
    expect(parse('preco=ate-50').preco).toBe('ate-50')
    expect(parse('preco=200-mais').preco).toBe('200-mais')
    expect(parse('preco=10-20').preco).toBeNull()
    expect(parse('preco=').preco).toBeNull()
  })

  test('disp: só em-estoque é real; ultimas/encomenda são ignorados', () => {
    expect(parse('disp=em-estoque').emEstoque).toBe(true)
    expect(parse('disp=ultimas').emEstoque).toBe(false)
    expect(parse('disp=encomenda').emEstoque).toBe(false)
    expect(parse('disp=ultimas&disp=em-estoque').emEstoque).toBe(true)
  })

  test('ordem desconhecida (inclusive mais-avaliados/melhor-nota) → relevância', () => {
    expect(parse('ordem=maior-preco').ordem).toBe('maior-preco')
    for (const ordem of ['mais-avaliados', 'melhor-nota', 'barato', '']) {
      expect(parse(`ordem=${ordem}`).ordem).toBe('relevancia')
    }
  })

  test('pagina: inteiro ≥ 1, senão 1', () => {
    expect(parse('pagina=2').pagina).toBe(2)
    for (const pagina of ['0', 'abc', '2.5', '-1', '1e3', '02', '', ' 2', '99999999999999999999']) {
      expect(parse(`pagina=${encodeURIComponent(pagina)}`).pagina, pagina).toBe(1)
    }
  })

  test('parâmetro de valor único repetido → vale o primeiro', () => {
    expect(parse('pagina=3&pagina=4').pagina).toBe(3)
    expect(parse('ordem=maior-preco&ordem=menor-preco').ordem).toBe('maior-preco')
  })

  test('q: sem espaços nas pontas; vazio → null', () => {
    expect(parse('q=++vela+de+7+dias++').q).toBe('vela de 7 dias')
    expect(parse('q=').q).toBeNull()
    expect(parse('q=+++').q).toBeNull()
  })

  test('q: no máximo 64 caracteres, o mesmo corte da busca (MAX_QUERY_CHARS)', () => {
    expect(MAX_QUERY_CHARS).toBe(64)
    expect(parse(`q=${'a'.repeat(64)}`).q).toBe('a'.repeat(64))
    expect(parse(`q=+${'a'.repeat(5000)}+`).q).toBe('a'.repeat(64))
    // o corte não deixa espaço na ponta
    expect(parse(`q=${'a'.repeat(63)}+b`).q).toBe('a'.repeat(63))
  })

  test('formato inesperado nunca lança: cai no padrão', () => {
    const weird = { linha: [1, 2], pagina: ['abc'], q: { x: 1 } } as unknown as Record<
      string,
      string | string[] | undefined
    >
    expect(parseCatalogParams(weird, ctx)).toEqual(empty)
    expect(parseCatalogParams({ linha: undefined, outro: 'x' }, ctx)).toEqual(empty)
  })
})

describe('catalogHref', () => {
  test('sem nada além do padrão → só o caminho', () => {
    expect(catalogHref('/shop', empty)).toBe('/shop')
  })

  test('ordem fixa dos parâmetros e padrão omitido', () => {
    const query: CatalogQuery = {
      pagina: 2,
      ordem: 'maior-preco',
      emEstoque: true,
      preco: 'ate-50',
      material: ['cera'],
      finalidade: ['protecao'],
      linha: ['ogum', 'oxum'],
      categoria: ['velas'],
      q: 'vela',
    }
    expect(catalogHref('/shop', query)).toBe(
      '/shop?q=vela&categoria=velas&linha=ogum&linha=oxum&finalidade=protecao&material=cera&preco=ate-50&disp=em-estoque&ordem=maior-preco&pagina=2',
    )
  })

  test('codifica espaços, acentos e símbolos em q', () => {
    const href = catalogHref('/shop', { ...empty, q: 'Iemanjá & Oxum #1' })
    expect(href).toBe('/shop?q=Iemanj%C3%A1+%26+Oxum+%231')
    expect(parse(href.split('?')[1]).q).toBe('Iemanjá & Oxum #1')
  })

  test('mudar filtro, ordem ou busca volta para a página 1', () => {
    const onPage3 = { ...empty, linha: ['ogum'], pagina: 3 }
    expect(catalogHref('/categoria/velas', onPage3, { linha: ['ogum', 'oxum'] })).toBe(
      '/categoria/velas?linha=ogum&linha=oxum',
    )
    expect(catalogHref('/shop', onPage3, { ordem: 'menor-preco' })).toBe(
      '/shop?linha=ogum&ordem=menor-preco',
    )
    expect(catalogHref('/shop', onPage3, { emEstoque: true })).toBe(
      '/shop?linha=ogum&disp=em-estoque',
    )
    expect(catalogHref('/shop', onPage3, { q: 'vela' })).toBe('/shop?q=vela&linha=ogum')
  })

  test('tirar um filtro ({ linha: [] }, { preco: null }, { q: null }) também volta à página 1', () => {
    const onPage3 = { ...empty, linha: ['ogum'], preco: 'ate-50', q: 'vela', pagina: 3 }
    expect(catalogHref('/shop', onPage3, { linha: [] })).toBe('/shop?q=vela&preco=ate-50')
    expect(catalogHref('/shop', onPage3, { preco: null })).toBe('/shop?q=vela&linha=ogum')
    expect(catalogHref('/shop', onPage3, { q: null })).toBe('/shop?linha=ogum&preco=ate-50')
  })

  test('filtro e página explícita juntos: vale a página pedida', () => {
    const query = { ...empty, linha: ['ogum'], pagina: 3 }
    expect(catalogHref('/shop', query, { linha: ['oxum'], pagina: 2 })).toBe(
      '/shop?linha=oxum&pagina=2',
    )
    expect(catalogHref('/shop', query, { linha: [], pagina: 2 })).toBe('/shop?pagina=2')
  })

  test('"+" literal em q vira %2B (não espaço) e volta igual', () => {
    const href = catalogHref('/shop', { ...empty, q: 'vela 7+1' })
    expect(href).toBe('/shop?q=vela+7%2B1')
    expect(parse(href.split('?')[1]).q).toBe('vela 7+1')
  })

  test('mudar só a página mantém os filtros', () => {
    const query = { ...empty, linha: ['ogum'], pagina: 3 }
    expect(catalogHref('/shop', query, { pagina: 4 })).toBe('/shop?linha=ogum&pagina=4')
    expect(catalogHref('/shop', query, { pagina: 1 })).toBe('/shop?linha=ogum')
  })

  test('sem mudança mantém a página atual', () => {
    expect(catalogHref('/shop', { ...empty, pagina: 3 })).toBe('/shop?pagina=3')
    expect(catalogHref('/shop', { ...empty, pagina: 3 }, {})).toBe('/shop?pagina=3')
  })

  test('não altera a consulta recebida', () => {
    const query = { ...empty, linha: ['ogum'], pagina: 3 }
    catalogHref('/shop', query, { linha: [], pagina: 2 })
    expect(query).toEqual({ ...empty, linha: ['ogum'], pagina: 3 })
  })
})

describe('ida e volta', () => {
  test.each([
    '/shop',
    '/shop?q=vela+de+7+dias',
    '/shop?q=Iemanj%C3%A1&categoria=velas&categoria=guias',
    '/categoria/velas?linha=ogum&linha=oxum&finalidade=protecao&material=cera&preco=50-100&disp=em-estoque&ordem=maior-preco&pagina=2',
    '/categoria/velas?ordem=menor-preco&pagina=7',
  ])('%s', (url) => {
    const [path, search = ''] = url.split('?')
    expect(catalogHref(path, parse(search))).toBe(url)
  })

  test('endereço fora do padrão vira o canônico', () => {
    expect(
      catalogHref('/shop', parse('pagina=1&ordem=relevancia&linha=oxum&linha=ogum&linha=xango&q=')),
    ).toBe('/shop?linha=ogum&linha=oxum')
  })
})

describe('isFiltered', () => {
  test('padrão (mesmo em outra página) → não filtrado', () => {
    expect(isFiltered(empty)).toBe(false)
    expect(isFiltered({ ...empty, pagina: 4 })).toBe(false)
  })

  test.each<[string, Partial<CatalogQuery>]>([
    ['linha', { linha: ['ogum'] }],
    ['finalidade', { finalidade: ['protecao'] }],
    ['material', { material: ['cera'] }],
    ['categoria', { categoria: ['velas'] }],
    ['preco', { preco: 'ate-50' }],
    ['disp', { emEstoque: true }],
    ['ordem', { ordem: 'menor-preco' }],
    ['q', { q: 'vela' }],
  ])('%s → filtrado', (_name, change) => {
    expect(isFiltered({ ...empty, ...change })).toBe(true)
  })
})
