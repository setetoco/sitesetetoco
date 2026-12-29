import { getPayload, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { SHIPPING_DATA_MESSAGE, WEIGHT_MESSAGE } from '@/fields/shippingData'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'

/**
 * Frete (etapa 10): a cotação precisa de peso e medidas do pacote, e o pedido do
 * SKU. Publicar exige SKU, peso e medidas > 0 no produto sem variações e em cada
 * variação; produto com variações não precisa dos seus; rascunho pode ficar sem.
 */
let payload: Payload
let photo: number
const startedAt = new Date()
const ts = startedAt.getTime()
const uid = () => `${Math.random().toString(36).slice(2)}-${ts}`

/** Erros de validação do Payload: caminho e mensagem de cada campo reprovado. */
async function errorsOf(promise: Promise<unknown>): Promise<{ path: string; message: string }[]> {
  try {
    await promise
  } catch (error) {
    const data = (error as { data?: { errors?: { path: string; message: string }[] } }).data
    if (!data?.errors) throw error
    return data.errors.map(({ path, message }) => ({ path, message }))
  }
  return []
}

const shipping = () => ({ sku: `SKU-${uid()}`, weight: 350, height: 15, width: 6, length: 6 })

/** Produto sem variações, publicado e válido; `extra` sobrescreve o que o teste quer quebrar. */
const product = (extra: Record<string, unknown>) =>
  ({
    title: 'Produto de teste',
    slug: `envio-${uid()}`,
    _status: 'published',
    inventory: 3,
    priceInBRLEnabled: true,
    priceInBRL: 1990,
    gallery: [{ image: photo }],
    ...shipping(),
    ...extra,
  }) as never

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload)
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('produto sem variações', () => {
  test.each([
    ['sem SKU', { sku: null }, 'sku'],
    ['com SKU vazio', { sku: '' }, 'sku'],
    ['com SKU só de espaços', { sku: '   ' }, 'sku'],
    ['sem peso', { weight: null }, 'weight'],
    ['com peso 0', { weight: 0 }, 'weight'],
    ['sem altura', { height: null }, 'height'],
    ['sem largura', { width: null }, 'width'],
    ['sem comprimento', { length: null }, 'length'],
  ])('publicado %s → recusa com a mensagem de envio', async (_, extra, path) => {
    expect(
      await errorsOf(payload.create({ collection: 'products', data: product(extra) })),
    ).toEqual([{ path, message: SHIPPING_DATA_MESSAGE }])
  })

  // "0,35" no campo de gramas (quem pensou em quilos) cotaria o frete de um pacote de 0,35 g.
  test.each([
    ['publicado', 'published', 0.35],
    ['publicado', 'published', 350.5],
    ['rascunho', 'draft', 0.35],
  ])(
    '%s com peso quebrado (%s, %d g) → recusa: gramas, em número inteiro',
    async (_, status, weight) => {
      expect(
        await errorsOf(
          payload.create({ collection: 'products', data: product({ _status: status, weight }) }),
        ),
      ).toEqual([{ path: 'weight', message: WEIGHT_MESSAGE }])
    },
  )

  test('medidas com vírgula continuam valendo (a cotação arredonda para cima)', async () => {
    const doc = await payload.create({
      collection: 'products',
      data: product({ height: 15.5, width: 6.2, length: 6.2 }),
    })
    expect(doc).toMatchObject({ height: 15.5, width: 6.2, length: 6.2 })
  })

  test('publicado com tudo → aceita', async () => {
    const doc = await payload.create({ collection: 'products', data: product({}) })
    expect(doc).toMatchObject({ weight: 350, height: 15, width: 6, length: 6 })
  })

  test('rascunho sem nada de envio → aceita', async () => {
    const draft = await payload.create({
      collection: 'products',
      data: product({
        _status: 'draft',
        sku: null,
        weight: null,
        height: null,
        width: null,
        length: null,
      }),
    })
    expect(draft._status).toBe('draft')
  })

  // Publicar um rascunho pelo painel (ou pela API) pode mandar só `{ _status: 'published' }`:
  // a regra vale para o SKU guardado no rascunho, não só para o que veio no pedido.
  test.each([
    ['sem SKU', null],
    ['com SKU vazio', ''],
  ])(
    'rascunho %s publicado só com `_status` (update parcial) → recusa e segue rascunho',
    async (_, sku) => {
      const draft = await payload.create({
        collection: 'products',
        data: product({ _status: 'draft', sku }),
      })
      expect(
        await errorsOf(
          payload.update({
            collection: 'products',
            id: draft.id,
            data: { _status: 'published' },
          }),
        ),
      ).toEqual([{ path: 'sku', message: SHIPPING_DATA_MESSAGE }])
      const stored = await payload.findByID({ collection: 'products', id: draft.id, draft: true })
      expect(stored._status).toBe('draft')
    },
  )

  test('rascunho completo publicado só com `_status` (update parcial) → aceita', async () => {
    // Controle do teste acima: o SKU, o peso e as medidas guardados contam no update parcial.
    const draft = await payload.create({
      collection: 'products',
      data: product({ _status: 'draft' }),
    })
    const published = await payload.update({
      collection: 'products',
      id: draft.id,
      data: { _status: 'published' },
    })
    expect(published).toMatchObject({ _status: 'published', sku: draft.sku, weight: 350 })
  })

  test('rascunho com peso negativo → recusa (o mínimo 0 do campo continua valendo)', async () => {
    const errors = await errorsOf(
      payload.create({ collection: 'products', data: product({ _status: 'draft', weight: -1 }) }),
    )
    expect(errors.map((e) => e.path)).toEqual(['weight'])
  })
})

describe('produto com variações e as variações', () => {
  let productID: number
  let colorID: number

  const withVariants = (extra: Record<string, unknown> = {}) =>
    product({ enableVariants: true, variantTypes: [colorID], inventory: 0, ...extra })

  beforeAll(async () => {
    colorID = (
      await payload.create({
        collection: 'variantTypes',
        data: { name: `cor-envio-${ts}`, label: 'Cor' },
      })
    ).id
    // com os dados de envio: as variações não dependem da regra do produto
    productID = (await payload.create({ collection: 'products', data: withVariants() })).id
  })

  /** Variação publicada e válida, cada uma com uma opção nova (o plugin recusa combinação repetida). */
  const variant = async (extra: Record<string, unknown>) => {
    const value = `cor-${uid()}`
    const option = await payload.create({
      collection: 'variantOptions',
      data: { variantType: colorID, label: value, value },
    })
    return {
      product: productID,
      options: [option.id],
      inventory: 2,
      priceInBRLEnabled: true,
      priceInBRL: 3490,
      _status: 'published',
      ...shipping(),
      ...extra,
    } as never
  }

  test('produto com variações publicado sem SKU, peso e medidas próprios → aceita', async () => {
    const data = withVariants({ sku: null, weight: null, height: null, width: null, length: null })
    const doc = await payload.create({ collection: 'products', data })
    expect(doc).toMatchObject({
      _status: 'published',
      enableVariants: true,
      sku: null,
      weight: null,
    })
  })

  test.each([
    ['sem SKU', { sku: null }, 'sku'],
    ['com SKU vazio', { sku: '' }, 'sku'],
    ['com SKU só de espaços', { sku: '   ' }, 'sku'],
    ['sem peso', { weight: null }, 'weight'],
    ['com peso 0', { weight: 0 }, 'weight'],
    ['sem altura', { height: null }, 'height'],
    ['sem largura', { width: null }, 'width'],
    ['sem comprimento', { length: null }, 'length'],
  ])('variação publicada %s → recusa com a mensagem de envio', async (_, extra, path) => {
    const data = await variant(extra)
    expect(await errorsOf(payload.create({ collection: 'variants', data }))).toEqual([
      { path, message: SHIPPING_DATA_MESSAGE },
    ])
  })

  test('variação com peso quebrado → recusa: gramas, em número inteiro', async () => {
    const data = await variant({ weight: 0.35 })
    expect(await errorsOf(payload.create({ collection: 'variants', data }))).toEqual([
      { path: 'weight', message: WEIGHT_MESSAGE },
    ])
  })

  test('variação publicada com tudo → aceita e guarda peso e medidas próprios', async () => {
    const doc = await payload.create({
      collection: 'variants',
      data: await variant({ weight: 40, height: 3 }),
    })
    expect(doc).toMatchObject({ weight: 40, height: 3, width: 6, length: 6 })
  })

  test.each([
    ['sem SKU', null],
    ['com SKU vazio', ''],
  ])(
    'variação em rascunho %s publicada só com `_status` (update parcial) → recusa e segue rascunho',
    async (_, sku) => {
      const draft = await payload.create({
        collection: 'variants',
        data: await variant({ _status: 'draft', sku }),
      })
      expect(
        await errorsOf(
          payload.update({
            collection: 'variants',
            id: draft.id,
            data: { _status: 'published' },
          }),
        ),
      ).toEqual([{ path: 'sku', message: SHIPPING_DATA_MESSAGE }])
      const stored = await payload.findByID({ collection: 'variants', id: draft.id, draft: true })
      expect(stored._status).toBe('draft')
    },
  )

  test('variação em rascunho completa publicada só com `_status` (update parcial) → aceita', async () => {
    const draft = await payload.create({
      collection: 'variants',
      data: await variant({ _status: 'draft' }),
    })
    const published = await payload.update({
      collection: 'variants',
      id: draft.id,
      data: { _status: 'published' },
    })
    expect(published).toMatchObject({ _status: 'published', sku: draft.sku, weight: 350 })
  })

  test('variação em rascunho sem nada de envio → aceita', async () => {
    const draft = await payload.create({
      collection: 'variants',
      data: await variant({
        _status: 'draft',
        sku: null,
        weight: null,
        height: null,
        width: null,
        length: null,
      }),
    })
    expect(draft._status).toBe('draft')
  })
})

describe('painel', () => {
  /** Grupo "Envio" (recolhível, sem nome: os campos ficam na raiz do documento). */
  const envio = (fields: Field[]): Field | undefined => {
    for (const field of fields) {
      if (field.type === 'collapsible' && field.label === 'Envio') return field
      const nested =
        field.type === 'tabs'
          ? envio(field.tabs.flatMap((tab) => tab.fields))
          : 'fields' in field && Array.isArray(field.fields)
            ? envio(field.fields)
            : undefined
      if (nested) return nested
    }
    return undefined
  }

  test.each(['products', 'variants'] as const)(
    '%s: grupo "Envio" com a ajuda e os rótulos em pt-BR',
    (slug) => {
      const group = envio(payload.collections[slug].config.fields)
      expect(group).toMatchObject({
        admin: { description: 'Peso e medidas do pacote já embalado' },
        fields: [
          {
            name: 'weight',
            type: 'number',
            label: 'Peso (g)',
            admin: { description: 'Em gramas, sem vírgula. Ex.: 350.' },
          },
          {
            type: 'row',
            fields: [
              { name: 'height', label: 'Altura (cm)' },
              { name: 'width', label: 'Largura (cm)' },
              { name: 'length', label: 'Comprimento (cm)' },
            ],
          },
        ],
      })
    },
  )
})
