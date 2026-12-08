import type { LexicalRichTextAdapter } from '@payloadcms/richtext-lexical'
import { getPayload, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { slugifyPt } from '@/fields/slug'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Regras do modelo de dados (etapa 2), provadas pela API local no banco de
 * teste, sem rede: slug em pt-BR, SKU único, estoque nunca negativo, produto
 * publicado só com foto e preço válido, variação coerente com os tipos do
 * produto. Nada aqui depende do seed.
 */
let payload: Payload
let photo: number
const startedAt = new Date()
const ts = startedAt.getTime()

/** Erro de validação do Payload: caminhos dos campos reprovados. */
async function invalidFields(promise: Promise<unknown>): Promise<string[]> {
  try {
    await promise
  } catch (error) {
    const data = (error as { data?: { errors?: { path: string }[] } }).data
    return (data?.errors ?? []).map((e) => e.path)
  }
  return []
}

/** Produto publicado válido; `extra` sobrescreve o que o teste quer quebrar. */
const product = (extra: Record<string, unknown>) =>
  ({
    title: 'Produto de teste',
    slug: `produto-${Math.random().toString(36).slice(2)}-${ts}`,
    _status: 'published',
    inventory: 3,
    priceInBRLEnabled: true,
    priceInBRL: 1990,
    gallery: [{ image: photo }],
    ...shippingData(),
    ...extra,
  }) as never

beforeAll(async () => {
  payload = await getPayload({ config })
  photo = await fakeMedia(payload)
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('slug em pt-BR', () => {
  // O Payload gera o slug no painel (navegador) e, ao salvar, normaliza o valor
  // recebido com o `slugify` do campo: é esse que precisa entender acentos.
  test('produto: acentos e cedilha viram letras simples', async () => {
    const doc = await payload.create({
      collection: 'products',
      data: product({
        title: 'Guia de Miçangas de Oxalá',
        slug: `Guia de Miçangas de Oxalá ${ts}`,
      }),
    })
    expect(doc.slug).toBe(`guia-de-micangas-de-oxala-${ts}`)
  })

  test('categoria: idem', async () => {
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Proteção ${ts}`, slug: `Proteção ${ts}` },
    })
    expect(doc.slug).toBe(`protecao-${ts}`)
  })

  test('slug editado à mão depois precisa ter o formato', async () => {
    const doc = await payload.create({
      collection: 'products',
      data: product({ slug: `editavel-${ts}` }),
    })
    expect(
      await invalidFields(
        payload.update({ collection: 'products', id: doc.id, data: { slug: `Guia Oxalá ${ts}` } }),
      ),
    ).toEqual(['slug'])
  })

  test('rascunho sem título (tela "criar") não trava o índice único: slug fica nulo', async () => {
    const a = await payload.create({
      collection: 'products',
      draft: true,
      data: { _status: 'draft' } as never,
    })
    const b = await payload.create({
      collection: 'products',
      draft: true,
      data: { _status: 'draft' } as never,
    })
    expect([a.slug, b.slug]).toEqual([null, null])
    expect(
      await invalidFields(
        payload.update({ collection: 'products', id: a.id, data: { _status: 'published' } }),
      ),
    ).toContain('slug')
  })

  test('slugifyPt: minúsculas, sem acento, hífen entre palavras, nada solto', () => {
    expect(slugifyPt('  Vela de 7 dias — Branca / Grande!  ')).toBe('vela-de-7-dias-branca-grande')
    expect(slugifyPt('Ação & Proteção')).toBe('acao-protecao')
    expect(slugifyPt('')).toBe('')
  })
})

describe('SKU e estoque', () => {
  test('SKU repetido entre produtos reprova', async () => {
    await payload.create({
      collection: 'products',
      data: product({ slug: `sku-a-${ts}`, sku: `SKU-${ts}` }),
    })
    expect(
      await invalidFields(
        payload.create({
          collection: 'products',
          data: product({ slug: `sku-b-${ts}`, sku: `SKU-${ts}` }),
        }),
      ),
    ).toEqual(['sku'])
  })

  test('estoque negativo reprova', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'products',
          data: product({ slug: `neg-${ts}`, inventory: -1 }),
        }),
      ),
    ).toEqual(['inventory'])
  })

  test('produto nasce sem variações (enableVariants = false, nunca nulo)', async () => {
    const doc = await payload.create({
      collection: 'products',
      data: product({ slug: `simples-${ts}` }),
    })
    expect(doc.enableVariants).toBe(false)
  })
})

describe('publicar exige foto e preço válido', () => {
  test('publicado sem foto reprova; rascunho sem foto pode', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'products',
          data: product({ slug: `sem-foto-${ts}`, gallery: [] }),
        }),
      ),
    ).toEqual(['gallery'])
    const draft = await payload.create({
      collection: 'products',
      data: product({ slug: `rascunho-${ts}`, gallery: [], _status: 'draft' }),
    })
    expect(draft._status).toBe('draft')
  })

  test.each([
    ['preço desligado', { priceInBRLEnabled: false }, 'priceInBRLEnabled'],
    ['preço zero', { priceInBRL: 0 }, 'priceInBRL'],
    ['preço com centavos quebrados (19.9)', { priceInBRL: 19.9 }, 'priceInBRL'],
    ['sem preço', { priceInBRL: null }, 'priceInBRL'],
  ])('publicado com %s reprova', async (_, extra, field) => {
    const data = product({ slug: `preco-${Math.random().toString(36).slice(2)}-${ts}`, ...extra })
    expect(await invalidFields(payload.create({ collection: 'products', data }))).toEqual([field])
  })

  test('rascunho sem preço pode', async () => {
    const draft = await payload.create({
      collection: 'products',
      data: product({
        slug: `rascunho-preco-${ts}`,
        priceInBRLEnabled: false,
        priceInBRL: null,
        _status: 'draft',
      }),
    })
    expect(draft._status).toBe('draft')
  })
})

describe('variações coerentes com os tipos do produto', () => {
  let productID: number
  let cor: { id: number }
  let tamanho: { id: number }
  let preta: { id: number }
  let branca: { id: number }
  let grande: { id: number }

  beforeAll(async () => {
    cor = await payload.create({
      collection: 'variantTypes',
      data: { name: `cor-${ts}`, label: 'Cor' },
    })
    tamanho = await payload.create({
      collection: 'variantTypes',
      data: { name: `tamanho-${ts}`, label: 'Tamanho' },
    })
    preta = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor.id, label: 'Preta', value: 'preta' },
    })
    branca = await payload.create({
      collection: 'variantOptions',
      data: { variantType: cor.id, label: 'Branca', value: 'branca' },
    })
    grande = await payload.create({
      collection: 'variantOptions',
      data: { variantType: tamanho.id, label: 'Grande', value: 'grande' },
    })
    productID = (
      await payload.create({
        collection: 'products',
        data: product({
          slug: `guia-${ts}`,
          enableVariants: true,
          variantTypes: [cor.id],
          inventory: 0,
        }),
      })
    ).id
  })

  const variant = (extra: Record<string, unknown>) =>
    ({
      product: productID,
      inventory: 2,
      priceInBRLEnabled: true,
      priceInBRL: 3490,
      _status: 'published',
      ...shippingData(),
      ...extra,
    }) as never

  test('uma opção por tipo do produto: cria', async () => {
    const doc = await payload.create({
      collection: 'variants',
      data: variant({ options: [preta.id], sku: `GUI-PRE-${ts}` }),
    })
    expect(doc.id).toBeTruthy()
  })

  test('SKU repetido entre variações reprova', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'variants',
          data: variant({ options: [branca.id], sku: `GUI-PRE-${ts}` }),
        }),
      ),
    ).toEqual(['sku'])
  })

  test('duas opções do mesmo tipo reprovam', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'variants',
          data: variant({ options: [preta.id, branca.id], sku: `GUI-2-${ts}` }),
        }),
      ),
    ).toEqual(['options'])
  })

  test('opção de um tipo que o produto não tem reprova', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'variants',
          data: variant({ options: [grande.id], sku: `GUI-G-${ts}` }),
        }),
      ),
    ).toEqual(['options'])
  })

  test('variação publicada sem preço válido reprova', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'variants',
          data: variant({ options: [branca.id], sku: `GUI-BRA-${ts}`, priceInBRL: 0 }),
        }),
      ),
    ).toEqual(['priceInBRL'])
  })
})

describe('campos da página do produto (aba "Detalhes do produto")', () => {
  /** Estado Lexical mínimo: um parágrafo com negrito e uma lista. */
  const usageCare = {
    root: {
      type: 'root',
      direction: null,
      format: '',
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
            {
              type: 'text',
              detail: 0,
              format: 1,
              mode: 'normal',
              style: '',
              text: 'Acenda em local firme.',
              version: 1,
            },
          ],
        },
        {
          type: 'list',
          listType: 'bullet',
          tag: 'ul',
          start: 1,
          direction: null,
          format: '',
          indent: 0,
          version: 1,
          children: [
            {
              type: 'listitem',
              value: 1,
              direction: null,
              format: '',
              indent: 0,
              version: 1,
              children: [
                {
                  type: 'text',
                  detail: 0,
                  format: 0,
                  mode: 'normal',
                  style: '',
                  text: 'Guarde longe do sol.',
                  version: 1,
                },
              ],
            },
          ],
        },
      ],
    },
  }

  const detailsTab = () => {
    const tabs = payload.collections.products.config.fields.find((f) => f.type === 'tabs')
    const tab =
      tabs?.type === 'tabs' ? tabs.tabs.find((t) => t.label === 'Detalhes do produto') : undefined
    return tab?.fields ?? []
  }
  const named = (fields: Field[], name: string) =>
    fields.find((f) => 'name' in f && f.name === name)

  test('origem, aviso de segurança e uso e cuidados: salvos e lidos de volta iguais', async () => {
    const doc = await payload.create({
      collection: 'products',
      data: product({
        slug: `campos-pagina-${ts}`,
        origin: 'Brasil',
        safetyNotice: 'Nunca deixe a vela acesa sem supervisão.',
        usageCare,
      }),
    })
    const read = await payload.findByID({ collection: 'products', id: doc.id, depth: 0 })
    expect(read).toMatchObject({
      origin: 'Brasil',
      safetyNotice: 'Nunca deixe a vela acesa sem supervisão.',
      usageCare,
    })
  })

  test.each([
    ['origin', 'text', 'Origem', 'Onde o produto é feito. Ex.: Brasil'],
    [
      'safetyNotice',
      'textarea',
      'Aviso de segurança',
      'Aparece em destaque na página. Obrigatório por lei (CDC art. 31) para produto com risco, como vela (fogo) ou objeto cortante.',
    ],
    [
      'usageCare',
      'richText',
      'Uso e cuidados',
      'Como usar e conservar. Não prescreva prática religiosa.',
    ],
  ])('%s: tipo, rótulo e ajuda em pt-BR, opcional', (name, type, label, description) => {
    const field = named(detailsTab(), name)
    expect(field).toMatchObject({ type, label, admin: { description } })
    expect((field as { required?: boolean }).required).not.toBe(true)
  })

  test('uso e cuidados: editor só com parágrafo, listas e negrito (sem título, link, mídia)', () => {
    const field = named(detailsTab(), 'usageCare') as { editor: LexicalRichTextAdapter }
    const features = [...field.editor.editorConfig.resolvedFeatureMap.keys()].sort()
    expect(features).toEqual([
      'bold',
      'orderedList',
      'paragraph',
      'toolbarFixed',
      'toolbarInline',
      'unorderedList',
    ])
  })

  test('saem do exemplo: "Seções" (layout) e "Produtos relacionados"', () => {
    const names = payload.collections.products.config.flattenedFields.map((f) => f.name)
    expect(names).toContain('title')
    expect(names).not.toContain('layout')
    expect(names).not.toContain('relatedProducts')
  })
})
