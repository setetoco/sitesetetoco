import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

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
import config from '@/payload.config'

import {
  clearFixturePhotoIds,
  deleteCatalogFixtures,
  FIXTURE_PRODUCTS,
  productFixtureIsStale,
  seedCatalogFixtures,
} from '../helpers/catalogFixtures'
import { fakeMedia } from '../helpers/media'
import { paragraph } from '@/endpoints/seed/richText'

/**
 * Etapa 7, tarefa 16: os produtos provisórios do seed completo (dados puros,
 * sem banco e sem rodar o seed, que apaga tudo). Precisam encher as categorias
 * (mais de 12 em Guias, para a paginação) e os filtros (Orixá, finalidade,
 * material, as 4 faixas de preço padrão, esgotado, variações), sem número
 * inventado nos nomes (docs/04-frontend/marca.md, Identidade 9).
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

/** Texto do 1º parágrafo de um rich text do Lexical (o formato do `paragraph` do seed). */
const firstParagraph = (doc: Product['usageCare']) => {
  const [first] = doc?.root.children ?? []
  return (first as { children?: { text?: string }[] } | undefined)?.children?.[0]?.text
}

/**
 * Etapa 8, tarefa 13: os campos da página de produto (origem, aviso de
 * segurança, uso e cuidados, ficha e fotos por variação) no seed e no catálogo
 * do e2e, que a tarefa 14 confere na tela. Só texto descritivo (docs/04-frontend/texto.md,
 * Texto para o cliente 5): nada de prática nem número inventado.
 */
describe('campos da página de produto', () => {
  test('vela do seed: aviso de segurança do fogo e origem', () => {
    const vela = productVelaData({} as never)
    expect(vela.safetyNotice).toBe(
      'Produto inflamável. Nunca deixe a vela acesa sem supervisão; mantenha longe de crianças, animais e materiais combustíveis. Use suporte adequado.',
    )
    expect(vela.origin).toBe('Brasil')
  })

  test('guia do seed: origem e uso e cuidados só de conservação', () => {
    const guia = productGuiaData({} as never)
    expect(guia.origin).toBe('Brasil')
    expect(firstParagraph(guia.usageCare)).toBe(
      'Guarde em local seco, longe do sol. Para limpar, use um pano macio e seco.',
    )
  })

  test('catálogo do e2e, produto 13: aviso, origem, uso e cuidados e ficha com medidas', () => {
    const item = FIXTURE_PRODUCTS.find((p) => p.slug === 'e2e-catalogo-13')!
    expect(item.details).toMatchObject({
      safetyNotice: 'Contém peças pequenas: mantenha longe de crianças.',
      origin: 'Brasil',
      weight: 40,
      height: 2,
      width: 30,
      length: 30,
    })
    expect(firstParagraph(item.details?.usageCare)).toBe(
      'Guarde em local seco, longe do sol. Para limpar, use um pano macio e seco.',
    )
  })

  test('catálogo do e2e, produto 13: 4 fotos, 2 gerais e 1 por tamanho, cada uma com seu alt', () => {
    const item = FIXTURE_PRODUCTS.find((p) => p.slug === 'e2e-catalogo-13')!
    expect(item.photos?.map(({ alt, option }) => ({ alt, option }))).toEqual([
      { alt: 'Guia de teste — foto 1', option: undefined },
      { alt: 'Guia de teste — foto 2', option: undefined },
      { alt: 'Guia de teste — foto 3, tamanho Pequena', option: 'e2e-pequena' },
      { alt: 'Guia de teste — foto 4, tamanho Grande', option: 'e2e-grande' },
    ])
    // cada foto é uma linha de mídia própria, que o `deleteCatalogFixtures` acha pelo arquivo
    const files = item.photos!.map(({ filename }) => filename)
    expect(new Set(files).size).toBe(files.length)
    for (const file of files) expect(file).toMatch(/^e2e-catalogo-.+\.webp$/)
  })

  test('catálogo do e2e: os outros produtos (o 01 inclusive) sem nenhum campo novo', () => {
    const others = FIXTURE_PRODUCTS.filter((p) => p.slug !== 'e2e-catalogo-13')
    expect(others.map((p) => p.slug)).toContain('e2e-catalogo-01')
    for (const p of others) {
      expect(p.details, p.slug).toBeUndefined()
      expect(p.photos, p.slug).toBeUndefined()
    }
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

/**
 * Etapa 8, tarefa 14 (correção 5): o seed não atualiza produto já gravado, então
 * o `beforeAll` do e2e apaga e grava de novo um 13 de antes de QUALQUER campo
 * novo (aviso, origem, uso e cuidados, as 4 fotos), não só do aviso.
 */
/** O mesmo rich text com um parágrafo a mais no fim. */
const twoParagraphs = (doc: NonNullable<Product['description']>) => ({
  root: { ...doc.root, children: [...doc.root.children, ...paragraph('Mais um.').root.children] },
})

describe('productFixtureIsStale', () => {
  const guide = FIXTURE_PRODUCTS.find((p) => p.slug === 'e2e-catalogo-13')!
  const simple = FIXTURE_PRODUCTS.find((p) => p.slug === 'e2e-catalogo-01')!
  const gallery = (n: number) => Array.from({ length: n }, (_, i) => ({ image: 500 + i }))
  const current = () => ({
    description: guide.details!.description,
    safetyNotice: guide.details!.safetyNotice,
    origin: guide.details!.origin,
    usageCare: guide.details!.usageCare,
    gallery: gallery(guide.photos!.length),
  })

  test('13 igual à lista: não está velho', () => {
    expect(productFixtureIsStale(current(), guide)).toBe(false)
  })

  test.each([
    ['aviso', { safetyNotice: 'Outro aviso.' }],
    ['origem', { origin: 'Portugal' }],
    ['aviso ausente', { safetyNotice: null }],
    ['uso e cuidados', { usageCare: paragraph('Outro texto.') }],
    ['uso e cuidados ausente', { usageCare: null }],
    ['descrição', { description: paragraph('Outro texto.') }],
    ['descrição ausente', { description: null }],
    ['3 fotos em vez de 4', { gallery: gallery(3) }],
    // P-2011: o texto inteiro conta, não só o 1º parágrafo
    ['2º parágrafo na descrição', { description: twoParagraphs(guide.details!.description!) }],
    ['2º parágrafo em uso e cuidados', { usageCare: twoParagraphs(guide.details!.usageCare!) }],
  ])('13 com %s diferente: está velho', (_label, change) => {
    expect(productFixtureIsStale({ ...current(), ...change }, guide)).toBe(true)
  })

  test('01 sem campos novos e com a foto compartilhada: não está velho; sem foto, está', () => {
    const doc = {
      description: null,
      safetyNotice: null,
      origin: null,
      usageCare: null,
      gallery: gallery(1),
    }
    expect(productFixtureIsStale(doc, simple)).toBe(false)
    expect(productFixtureIsStale({ ...doc, gallery: [] }, simple)).toBe(true)
  })
})

/**
 * Etapa 8, tarefa 14 (correção 3) e tarefa 15 (correção 1): uma rodada morta no
 * meio (sem teardown) deixa nas fotos do 13 um id do Cloudinary, o falso do
 * `showFixturePhotos` (e2e) ou o de verdade do `showRealGuidePhotos` (perf); o
 * `ensureMedia` reusa a linha pelo arquivo. O seed limpa qualquer id antes de
 * gravar: toda rodada começa sem foto "com arquivo" (senão a categoria da rodada
 * seguinte mediria com a foto de verdade no card do 13). Banco de teste
 * compartilhado: só as linhas daqui, apagadas no fim.
 */
describe('catálogo do e2e: id falso das fotos', () => {
  const FAKE_PREFIX = 'e2e-sem-arquivo/'
  const PHOTOS = FIXTURE_PRODUCTS.find((p) => p.slug === 'e2e-catalogo-13')!.photos!
  /** Os Orixás das fixtures (slug do `seedHome`); os que faltarem são criados e apagados aqui. */
  const ORIXAS = [
    { title: 'Ogum', slug: 'ogum' },
    { title: 'Oxum', slug: 'oxum' },
    { title: 'Iemanjá', slug: 'iemanja' },
    { title: 'Xangô', slug: 'xango' },
  ]
  const context = { disableRevalidate: true }
  let payload: Payload
  const createdMedia: number[] = []
  const createdOrixas: number[] = []

  const mediaByFile = async (filename: string) => {
    const { docs } = await payload.find({
      collection: 'media',
      where: { filename: { equals: filename } },
      depth: 0,
      limit: 1,
      pagination: false,
    })
    return docs[0]
  }

  /** Linha de mídia pelo arquivo (achada ou criada) com o id do Cloudinary dado. */
  const mediaWithId = async (filename: string, cloudinaryPublicId: string | null) => {
    const found = await mediaByFile(filename)
    const id = found?.id ?? (await fakeMedia(payload, 'Foto de teste', filename))
    if (!found) createdMedia.push(id)
    await payload.db.updateOne({ collection: 'media', id, data: { cloudinaryPublicId } })
    return id
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    for (const orixa of ORIXAS) {
      const { totalDocs } = await payload.count({
        collection: 'orixas',
        where: { slug: { equals: orixa.slug } },
      })
      if (totalDocs > 0) continue
      createdOrixas.push((await payload.create({ collection: 'orixas', data: orixa, context })).id)
    }
  })

  afterEach(async () => {
    await payload.db.deleteMany({ collection: 'media', where: { id: { in: createdMedia } } })
    createdMedia.length = 0
  })

  afterAll(async () => {
    await deleteCatalogFixtures(payload)
    for (const id of createdOrixas) await payload.delete({ collection: 'orixas', id, context })
  })

  test('clearFixturePhotoIds: as fotos das fixtures perdem o id, falso ou de verdade; outro arquivo fica', async () => {
    const fake = await mediaWithId(PHOTOS[0]!.filename, `${FAKE_PREFIX}${PHOTOS[0]!.filename}`)
    // o id que uma rodada do perf morta no meio deixa (tests/helpers/productPhoto.ts)
    const real = await mediaWithId(PHOTOS[1]!.filename, 'test/e2e-perf-produto-foto-1794339819203')
    const other = await mediaWithId(`outra-${Date.now()}.webp`, `${FAKE_PREFIX}outra.webp`)

    await clearFixturePhotoIds(payload)

    const after = async (id: number) =>
      (await payload.findByID({ collection: 'media', id, depth: 0 })).cloudinaryPublicId
    expect(await after(fake)).toBeNull()
    expect(await after(real)).toBeNull()
    expect(await after(other)).toBe(`${FAKE_PREFIX}outra.webp`)
  })

  test('seedCatalogFixtures começa limpando o id falso deixado por uma rodada morta', async () => {
    const { filename } = PHOTOS[2]!
    await mediaWithId(filename, `${FAKE_PREFIX}${filename}`)

    await seedCatalogFixtures(payload)

    const media = await mediaByFile(filename)
    expect(media?.cloudinaryPublicId).toBeNull()
  })
})
