import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { slugifyPt } from '@/lib/slug'
import { getProductPage, loadProductPage } from '@/lib/product/load'
import type { ProductPageData } from '@/lib/product/types'
import { lowestPriceCents } from '@/lib/productPrice'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 8, tarefa 5: a leitura da página de produto por slug. Todas as
 * variações publicadas (consulta própria, nunca o join de 10 do produto),
 * grupos na ordem do cadastro, rascunho só no modo rascunho, 404 (null) sem
 * preço vendável. Banco de teste compartilhado: só as linhas criadas aqui.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
const media: number[] = []
const slugs = {
  main: `vela-load-${stamp}`,
  simple: `guia-load-${stamp}`,
  draft: `rascunho-load-${stamp}`,
  noPrice: `sem-preco-load-${stamp}`,
  deleted: `apagado-load-${stamp}`,
}
const ids = {} as Record<'tamanho' | 'cor' | 'catFirst' | 'catSecond' | 'draftVariant', number>
const optionIds = {} as Record<string, number>
const prices: number[] = []
let main: ProductPageData | null

/** Rich text mínimo do Lexical (um parágrafo). */
const paragraph = (text: string) => ({
  root: {
    type: 'root',
    direction: null,
    format: '' as const,
    indent: 0,
    version: 1,
    children: [
      {
        type: 'paragraph',
        direction: null,
        format: '',
        indent: 0,
        version: 1,
        textFormat: 0,
        textStyle: '',
        children: [
          { type: 'text', text, detail: 0, format: 0, mode: 'normal', style: '', version: 1 },
        ],
      },
    ],
  },
})

beforeAll(async () => {
  payload = await getPayload({ config })

  for (const [index, alt] of ['Vela branca', 'Vela vermelha'].entries()) {
    const id = await fakeMedia(payload, alt)
    await payload.db.updateOne({
      collection: 'media',
      id,
      data: { cloudinaryPublicId: `teste/produto-${stamp}-${index}` },
    })
    media.push(id)
  }

  // Nome com carimbo: nomes de categoria e de material são únicos (D-0030), e uma rodada que
  // morreu antes da limpeza não pode derrubar a seguinte.
  const taxonomy = (collection: 'categories' | 'materials', title: string) =>
    payload
      .create({
        collection,
        data: { title: `${title} ${stamp}`, slug: slugifyPt(`${title} ${stamp}`) },
        context,
      })
      .then((doc) => doc.id)
  ids.catFirst = await taxonomy('categories', 'Velas load')
  ids.catSecond = await taxonomy('categories', 'Outra load')
  const cera = await taxonomy('materials', 'Cera load')
  const pavio = await taxonomy('materials', 'Pavio load')

  // `cor` criado antes de `tamanho`, mas o produto lista tamanho primeiro: vale a ordem do produto
  ids.cor = (
    await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-load-${stamp}`, label: 'Cor' },
      context,
    })
  ).id
  ids.tamanho = (
    await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-load-${stamp}`, label: 'Tamanho' },
      context,
    })
  ).id
  const option = async (type: number, label: string, value: string) => {
    const doc = await payload.create({
      collection: 'variantOptions',
      data: { variantType: type, label, value },
      context,
    })
    optionIds[value] = doc.id
  }
  // ordem do cadastro diferente da alfabética e da ordem em que as variações são criadas
  for (const [label, value] of [
    ['Vermelha', 'Vermelha'],
    ['Branca', 'Branca'],
    ['Verde Musgo', 'Verde Musgo'],
    ['Preta', 'Preta'],
  ]) {
    await option(ids.cor, label!, value!)
  }
  for (const value of ['P', 'M', 'G', 'GG']) await option(ids.tamanho, value, value)

  const product = (slug: string, data: Record<string, unknown>, draft = false) =>
    payload
      .create({
        collection: 'products',
        data: {
          title: `Produto ${slug}`,
          slug,
          gallery: [{ image: media[0] }],
          priceInBRLEnabled: true,
          priceInBRL: 5000,
          inventory: 4,
          _status: draft ? 'draft' : 'published',
          ...shippingData(),
          ...data,
        },
        draft,
        context,
      })
      .then((doc) => doc.id)

  const mainId = await product(slugs.main, {
    enableVariants: true,
    variantTypes: [ids.tamanho, ids.cor],
    inventory: 0,
    categories: [ids.catFirst, ids.catSecond],
    materials: [pavio, cera],
    origin: '',
    safetyNotice: '   ',
    sku: `VELA-${stamp}`,
    weight: 700,
    height: 8,
    width: 8.5,
    length: 14,
    gallery: [{ image: media[0] }, { image: media[1], variantOption: optionIds.Vermelha }],
    meta: { title: '  ', description: 'Vela de sete dias.', image: media[1] },
  })
  // 12 variações publicadas (3 cores × 4 tamanhos), criadas na ordem inversa das opções
  let n = 0
  let blankSku = 0
  for (const cor of ['Verde Musgo', 'Branca', 'Vermelha']) {
    for (const tamanho of ['GG', 'G', 'M', 'P']) {
      const cents = 2000 - n * 50
      prices.push(cents)
      const { id } = await payload.create({
        collection: 'variants',
        data: {
          product: mainId,
          options: [optionIds[tamanho]!, optionIds[cor]!],
          inventory: n === 0 ? 0 : n,
          priceInBRLEnabled: true,
          priceInBRL: cents,
          _status: 'published',
          ...shippingData(),
          sku: `VELA-${stamp}-${n}`,
        },
        context,
      })
      if (n === 0) blankSku = id
      n++
    }
  }
  // o painel não publica variação sem SKU, peso ou medidas: só uma linha antiga chega assim ao banco
  await payload.db.updateOne({
    collection: 'variants',
    id: blankSku,
    data: { sku: '  ', weight: null, height: null },
  })
  // rascunho com o menor preço e uma cor só dele: nem a variação, nem a cor, nem o preço entram
  ids.draftVariant = (
    await payload.create({
      collection: 'variants',
      data: {
        product: mainId,
        options: [optionIds.P!, optionIds.Preta!],
        inventory: 9,
        priceInBRLEnabled: true,
        priceInBRL: 100,
        _status: 'draft',
      },
      draft: true,
      context,
    })
  ).id

  const simpleId = await product(slugs.simple, {
    origin: '  Brasil ',
    safetyNotice: 'Não deixe a vela acesa sem supervisão.',
    usageCare: paragraph('Guarde longe do sol.'),
    description: paragraph('Guia de miçangas.'),
    inventory: 7,
    priceInBRL: 3490,
  })
  // sem SKU, peso e medidas a ficha não mostra essas linhas; o painel não publica
  // assim (src/fields/shippingData.ts): só uma linha antiga chega desse jeito ao banco
  await payload.db.updateOne({
    collection: 'products',
    id: simpleId,
    data: { sku: null, weight: null, height: null, width: null, length: null },
  })
  await product(slugs.draft, {}, true)
  const noPrice = await product(slugs.noPrice, {})
  // o painel não publica sem preço: só uma linha antiga chega assim ao banco
  await payload.db.updateOne({
    collection: 'products',
    id: noPrice,
    data: { priceInBRLEnabled: false },
  })
  const deleted = await product(slugs.deleted, {})
  await payload.update({
    collection: 'products',
    id: deleted,
    data: { deletedAt: new Date().toISOString() },
    context,
  })

  main = await loadProductPage(payload, slugs.main, { draft: false })
})

afterAll(async () => {
  // sem o id público, a limpeza apaga a mídia só no banco (sem chamar o Cloudinary)
  for (const id of media) {
    await payload.db.updateOne({ collection: 'media', id, data: { cloudinaryPublicId: null } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('loadProductPage: variações', () => {
  test('todas as 12 variações publicadas (não o join de 10), sem a rascunho', () => {
    expect(main?.variants).toHaveLength(12)
    expect(main?.variants.some((v) => v.id === ids.draftVariant)).toBe(false)
  })

  test('cada variação: opções, preço vendável, estoque, SKU, peso e medidas (vazio → null), na ordem do cadastro', () => {
    expect(main?.variants.map((v) => v.cents)).toEqual(prices)
    expect(main?.variants[0]).toEqual({
      id: expect.any(Number),
      optionIds: [optionIds.GG, optionIds['Verde Musgo']],
      cents: 2000,
      inventory: 0,
      sku: null,
      weightGrams: null,
      // sem a altura, nenhuma medida (nunca só duas)
      dimensionsCm: null,
    })
    // os da variação, não os do produto (700 g, 8 × 8,5 × 14)
    expect(main?.variants[1]).toMatchObject({
      inventory: 1,
      sku: `VELA-${stamp}-1`,
      weightGrams: 350,
      dimensionsCm: { height: 15, width: 6, length: 6 },
    })
  })

  test('grupos na ordem do produto, opções na ordem do cadastro, só as usadas por variação publicada', () => {
    const choice = (value: string, label = value) => ({
      id: optionIds[value],
      label,
      slug: slugifyPt(value),
    })
    expect(main?.groups).toEqual([
      {
        typeId: ids.tamanho,
        label: 'Tamanho',
        options: ['P', 'M', 'G', 'GG'].map((v) => choice(v)),
      },
      {
        typeId: ids.cor,
        label: 'Cor',
        options: [choice('Vermelha'), choice('Branca'), choice('Verde Musgo')],
      },
    ])
    expect(main?.groups[1]?.options[2]?.slug).toBe('verde-musgo')
  })

  test('cents = lowestPriceCents (a variação rascunho, mais barata, não conta)', () => {
    expect(main?.cents).toBe(Math.min(...prices))
    expect(main?.cents).toBe(
      lowestPriceCents(
        {
          _status: 'published',
          deletedAt: null,
          priceInBRLEnabled: true,
          priceInBRL: 5000,
          enableVariants: true,
        },
        prices.map((priceInBRL) => ({
          _status: 'published' as const,
          priceInBRLEnabled: true,
          priceInBRL,
        })),
      ),
    )
  })
})

describe('loadProductPage: dados do produto', () => {
  test('produto com variação: cabeçalho, ficha, galeria e SEO', () => {
    expect(main).toMatchObject({
      slug: slugs.main,
      title: `Produto ${slugs.main}`,
      isDraft: false,
      hasVariants: true,
      inventory: 0,
      sku: `VELA-${stamp}`,
      // a primeira categoria do produto, não a primeira criada nem a do cadastro
      // sem ícone escolhido no painel: o heptagrama da marca (o substituto da foto usa)
      category: {
        title: `Velas load ${stamp}`,
        slug: slugifyPt(`Velas load ${stamp}`),
        icon: 'heptagram',
      },
      materials: [`Pavio load ${stamp}`, `Cera load ${stamp}`],
      weightGrams: 700,
      dimensionsCm: { height: 8, width: 8.5, length: 14 },
      origin: null,
      safetyNotice: null,
      description: null,
      usageCare: null,
    })
    expect(main?.gallery).toEqual([
      { image: { publicId: `teste/produto-${stamp}-0`, alt: 'Vela branca' }, optionId: null },
      {
        image: { publicId: `teste/produto-${stamp}-1`, alt: 'Vela vermelha' },
        optionId: optionIds.Vermelha,
      },
    ])
    expect(main?.meta).toEqual({
      title: null,
      description: 'Vela de sete dias.',
      image: {
        // o plugin do Cloudinary monta o endereço do id público (e do tipo do arquivo)
        url: expect.stringMatching(
          new RegExp(`^https://res\\.cloudinary\\.com/.+/teste/produto-${stamp}-1`),
        ),
        width: 1,
        height: 1,
        alt: 'Vela vermelha',
      },
    })
  })

  test('produto sem variação: sem grupos nem variações, preço e textos do produto', async () => {
    const simple = await loadProductPage(payload, slugs.simple, { draft: false })
    expect(simple).toMatchObject({
      cents: 3490,
      hasVariants: false,
      inventory: 7,
      sku: null,
      groups: [],
      variants: [],
      category: null,
      materials: [],
      weightGrams: null,
      dimensionsCm: null,
      origin: 'Brasil',
      safetyNotice: 'Não deixe a vela acesa sem supervisão.',
      usageCare: paragraph('Guarde longe do sol.'),
      description: paragraph('Guia de miçangas.'),
      meta: { title: null, description: null, image: null },
    })
  })
})

describe('loadProductPage: o que vira 404 (null)', () => {
  test('slug inexistente', async () => {
    expect(await loadProductPage(payload, `nao-existe-${stamp}`, { draft: false })).toBeNull()
  })

  test('rascunho: null fora do modo rascunho; no modo rascunho, o produto com isDraft', async () => {
    expect(await loadProductPage(payload, slugs.draft, { draft: false })).toBeNull()
    expect(await loadProductPage(payload, slugs.draft, { draft: true })).toMatchObject({
      slug: slugs.draft,
      isDraft: true,
    })
  })

  test('sem preço vendável: null fora do modo rascunho; aparece no modo rascunho', async () => {
    expect(await loadProductPage(payload, slugs.noPrice, { draft: false })).toBeNull()
    expect(await loadProductPage(payload, slugs.noPrice, { draft: true })).toMatchObject({
      slug: slugs.noPrice,
      isDraft: true,
    })
  })

  test('apagado (lixeira): null nos dois modos', async () => {
    expect(await loadProductPage(payload, slugs.deleted, { draft: false })).toBeNull()
    expect(await loadProductPage(payload, slugs.deleted, { draft: true })).toBeNull()
  })
})

test('getProductPage devolve a mesma leitura pública (o cache é o unstable_cache, simulado aqui)', async () => {
  expect(await getProductPage(slugs.main)).toEqual(main)
  expect(await getProductPage(slugs.draft)).toBeNull()
})
