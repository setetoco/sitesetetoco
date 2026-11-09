import { describe, expect, test } from 'vitest'

import {
  catalogProductData,
  catalogProducts,
  catalogVariantsData,
  materials as SEED_MATERIALS,
  purposes as SEED_PURPOSES,
  type CatalogRefs,
} from '@/endpoints/seed/catalogProducts'
import { orixas as SEED_ORIXAS } from '@/endpoints/seed/home'
import { catalogSettingsData } from '@/endpoints/seed'
import { productGuiaData } from '@/endpoints/seed/product-guia'
import { productVelaData } from '@/endpoints/seed/product-vela'
import {
  DEFAULT_PRICE_LIMITS,
  priceRanges,
  validatePriceLimits,
  validateSynonymGroups,
} from '@/lib/catalog/settings'
import { normalizePhrase } from '@/lib/search/terms'
import { CATEGORIES } from '@/lib/categories'
import type { Product } from '@/payload-types'

/**
 * Etapa 7, tarefa 16: os produtos provisórios do seed completo (dados puros,
 * sem banco e sem rodar o seed, que apaga tudo). Precisam encher as categorias
 * (mais de 12 em Guias, para a paginação) e os filtros (Orixá, finalidade,
 * material, as 4 faixas de preço padrão, esgotado, variações), sem número
 * inventado nos nomes (docs/design.md, Identidade 9).
 */

const SEED_ORIXA_TITLES = SEED_ORIXAS.map((o) => o.title)

// Os dois produtos que o seed já cria: slugs e SKUs não podem repetir.
const existing = [productVelaData({} as never), productGuiaData({} as never)]

/** Fakes com id e título, no formato dos docs que o seed acha ou cria. */
const docs = <T>(titles: readonly string[], offset: number) =>
  titles.map((title, i) => ({ id: offset + i, title }) as T)

const refs: CatalogRefs = {
  categories: docs(CATEGORIES, 100),
  orixas: docs(SEED_ORIXA_TITLES, 200),
  purposes: docs(SEED_PURPOSES, 300),
  materials: docs(SEED_MATERIALS, 400),
  images: {
    vela: { id: 501 } as never,
    guiaPreta: { id: 502 } as never,
    guiaBranca: { id: 503 } as never,
  },
  variantType: { id: 601 } as never,
  variantOptions: [{ id: 701, value: 'preta' } as never, { id: 702, value: 'branca' } as never],
}

const FORBIDDEN =
  /mais vendid|vendid|avalia|estrela|nota\b|restam|últimas|unidades|esgotando|promo|oferta|desconto|exemplo/i

describe('produtos provisórios do seed', () => {
  test('mais de 12 em Guias (2 páginas) e um guia para cada Orixá do seed', () => {
    const guias = catalogProducts.filter((p) => p.category === 'Guias')
    expect(guias.length).toBeGreaterThan(12)
    for (const title of SEED_ORIXA_TITLES) {
      expect(
        guias.some((p) => p.orixas.includes(title)),
        title,
      ).toBe(true)
    }
    expect(catalogProducts.filter((p) => p.category === 'Velas').length).toBeGreaterThanOrEqual(5)
  })

  test('cada produto: categoria, Orixá(s), finalidade e material que existem no seed', () => {
    for (const p of catalogProducts) {
      expect(CATEGORIES, p.title).toContain(p.category)
      expect(p.orixas.length, p.title).toBeGreaterThanOrEqual(1)
      for (const orixa of p.orixas) expect(SEED_ORIXA_TITLES, p.title).toContain(orixa)
      expect(SEED_PURPOSES, p.title).toContain(p.purpose)
      expect(SEED_MATERIALS, p.title).toContain(p.material)
    }
  })

  test('slugs e SKUs únicos (também contra a vela e a guia que o seed já cria)', () => {
    const built = catalogProducts.map((p) => catalogProductData(p, refs))
    const slugs = [...built, ...existing].map((p) => p.slug)
    expect(slugs.every((slug) => typeof slug === 'string' && slug.length > 0)).toBe(true)
    expect(new Set(slugs).size).toBe(slugs.length)

    const skus = [...built, ...existing].map((p) => p.sku)
    expect(new Set(skus).size).toBe(skus.length)

    const variantSkus = [
      'GUI-MIC-BRA',
      'GUI-MIC-PRE',
      ...catalogProducts.flatMap((p) => (p.variants ?? []).map((v) => v.sku)),
    ]
    expect(new Set(variantSkus).size).toBe(variantSkus.length)
  })

  test('preços inteiros em centavos, > 0, nas 4 faixas padrão', () => {
    const prices = catalogProducts.flatMap((p) => [
      p.priceInBRL,
      ...(p.variants ?? []).map((v) => v.priceInBRL),
    ])
    for (const price of prices) {
      expect(Number.isInteger(price)).toBe(true)
      expect(price).toBeGreaterThan(0)
    }
    for (const range of priceRanges(DEFAULT_PRICE_LIMITS)) {
      const inRange = catalogProducts.some(
        (p) =>
          p.priceInBRL > range.minCents &&
          (range.maxCents === null || p.priceInBRL <= range.maxCents),
      )
      expect(inRange, range.label).toBe(true)
    }
  })

  test('pelo menos 1 esgotado e 1 com variações', () => {
    expect(catalogProducts.some((p) => !p.variants && p.inventory === 0)).toBe(true)
    expect(catalogProducts.some((p) => (p.variants?.length ?? 0) >= 2)).toBe(true)
  })

  test('nomes e descrições sem número inventado (avaliação, venda, escassez)', () => {
    for (const p of catalogProducts) {
      expect(p.title, p.title).not.toMatch(FORBIDDEN)
      expect(p.description, p.title).not.toMatch(FORBIDDEN)
      // "7 dias" é o tipo da vela, não número inventado
      expect(p.title.replace(/\b7 dias\b/, ''), p.title).not.toMatch(/\d/)
    }
  })
})

describe('entrada do payload.create', () => {
  test('produto publicado, com foto, preço e as relações pelos ids', () => {
    const item = catalogProducts.find((p) => p.title === 'Guia de Ogum em miçanga')!
    const data = catalogProductData(item, refs)

    expect(data._status).toBe('published')
    expect(data.priceInBRLEnabled).toBe(true)
    expect(data.priceInBRL).toBe(item.priceInBRL)
    expect(data.inventory).toBe(item.inventory)
    expect(data.enableVariants).toBe(false)
    expect(data.gallery).toEqual([{ image: refs.images.guiaPreta }])
    expect(data.categories).toEqual([{ id: 107, title: 'Guias' }])
    expect(data.orixas).toEqual([{ id: 202, title: 'Ogum' }])
    expect(data.purposes).toEqual([{ id: 300, title: 'Proteção' }])
    expect(data.materials).toEqual([{ id: 401, title: 'Miçanga' }])
    expect(data.meta?.title).toBe(item.title)
    expect(data).not.toHaveProperty('isExample')
    expect(catalogVariantsData(item, { id: 1 } as Product, refs)).toEqual([])
  })

  test('produto com variações: tipo Cor, foto por opção e uma variação publicada por opção', () => {
    const item = catalogProducts.find((p) => p.variants)!
    const data = catalogProductData(item, refs)

    expect(data.enableVariants).toBe(true)
    expect(data.variantTypes).toEqual([refs.variantType])
    expect(data.inventory).toBe(0)
    expect(data.gallery).toEqual([
      { image: refs.images.guiaPreta, variantOption: refs.variantOptions[0] },
      { image: refs.images.guiaBranca, variantOption: refs.variantOptions[1] },
    ])

    const product = { id: 9 } as Product
    const variants = catalogVariantsData(item, product, refs)
    expect(variants).toHaveLength(item.variants!.length)
    for (const [i, variant] of variants.entries()) {
      const source = item.variants![i]!
      expect(variant).toMatchObject({
        product,
        sku: source.sku,
        inventory: source.inventory,
        priceInBRLEnabled: true,
        priceInBRL: source.priceInBRL,
        _status: 'published',
      })
      expect(variant.options).toEqual([refs.variantOptions.find((o) => o.value === source.option)])
    }
  })

  test('título que não existe no seed interrompe o seed (sem relação vazia)', () => {
    const item = { ...catalogProducts[0]!, orixas: ['Exu'] }
    expect(() => catalogProductData(item, refs)).toThrow('Seed: falta Exu')
  })
})

/**
 * Etapa 7, tarefa 26: o global "Catálogo" do seed (faixas do protótipo e a lista
 * inicial de sinônimos que o dono revisa). Passa pelas mesmas regras do painel.
 */
describe('global Catálogo do seed', () => {
  test('faixas do protótipo (50, 100, 200), válidas como no painel', () => {
    const limits = catalogSettingsData.priceLimits.map((row) => row.value)
    expect(limits).toEqual(DEFAULT_PRICE_LIMITS)
    expect(validatePriceLimits(limits)).toBe(true)
  })

  test('sinônimos válidos como no painel e nenhum termo em dois grupos', () => {
    const groups = catalogSettingsData.synonyms
    expect(groups.length).toBeGreaterThan(0)
    expect(validateSynonymGroups(groups)).toBe(true)

    // também pelo jeito da busca (pontuação vira espaço): "Pomba-gira" = "Pomba Gira"
    const phrases = groups.flatMap(({ terms }) => terms.map(({ term }) => normalizePhrase(term)))
    expect(new Set(phrases).size).toBe(phrases.length)
  })

  test('grupos dos Orixás do seed e das guias', () => {
    const groups = catalogSettingsData.synonyms.map(({ terms }) => terms.map(({ term }) => term))
    expect(groups).toEqual([
      ['Iemanjá', 'Yemanjá', 'Janaína'],
      ['Oxóssi', 'Odé'],
      ['Ogum', 'Ogun'],
      ['Xangô', 'Shango'],
      ['Iansã', 'Oyá'],
      ['Oxum', 'Oshun'],
      ['Obaluaiê', 'Omulu', 'Omolu'],
      ['Nanã', 'Nanã Buruquê'],
      ['guia', 'fio de contas', 'colar'],
    ])
    // o primeiro termo de cada grupo de Orixá (todos menos o das guias) é o nome cadastrado no seed
    const orixaGroups = groups.filter((group) => !group.includes('guia'))
    expect(orixaGroups).toHaveLength(8)
    for (const [first] of orixaGroups) expect(SEED_ORIXA_TITLES).toContain(first)
  })
})
