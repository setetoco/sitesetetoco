// @vitest-environment node
import { getPayload, type CollectionSlug, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import {
  adminOrOutsideTrash,
  adminOrPublishedOutsideTrash,
  adminOrPublishedStatus,
} from '@/access/adminOrPublishedStatus'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * P-1719: a lixeira é só do painel. Produtos, variações, tipos e opções de variação na lixeira
 * não aparecem para quem não é admin por nenhum caminho de leitura: busca com `trash=true`,
 * busca pelo `deletedAt`, id, contagem, rascunho e junção de outra coleção. O admin vê tudo.
 * Pela Local API com `overrideAccess: false`, que aplica as mesmas regras que a REST.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }

const admin = { id: 1, email: 'dono@exemplo.com.br', roles: ['admin'], collection: 'users' }
const customer = {
  id: 2,
  email: 'cliente@exemplo.com.br',
  roles: ['customer'],
  collection: 'users',
}
const readers = [
  ['visitante', null],
  ['cliente', customer],
] as const

type Kept = { live: number; trashed: number }
const ids = {} as Record<'products' | 'variants' | 'variantTypes' | 'variantOptions', Kept> & {
  type: number
  product: number
}

const toTrash = (collection: CollectionSlug, id: number) =>
  payload.update({ collection, id, data: { deletedAt: new Date().toISOString() }, context })

beforeAll(async () => {
  payload = await getPayload({ config })
  const photo = await fakeMedia(payload, 'Foto da lixeira')

  const type = async (name: string) =>
    (
      await payload.create({
        collection: 'variantTypes',
        data: { name: `${name}-lixeira-${stamp}`, label: 'Tamanho' },
        context,
      })
    ).id
  ids.variantTypes = { live: await type('vivo'), trashed: await type('morto') }
  ids.type = ids.variantTypes.live

  const option = async (value: string) =>
    (
      await payload.create({
        collection: 'variantOptions',
        data: { variantType: ids.type, label: value, value },
        context,
      })
    ).id
  ids.variantOptions = { live: await option('p'), trashed: await option('g') }

  const product = async (name: string, data = {}) =>
    (
      await payload.create({
        collection: 'products',
        data: {
          title: `Vela ${name} lixeira ${stamp}`,
          slug: `${name}-lixeira-${stamp}`,
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          priceInBRL: 2990,
          inventory: 4,
          _status: 'published',
          ...shippingData(),
          ...data,
        },
        context,
      })
    ).id
  ids.products = { live: await product('viva'), trashed: await product('morta') }
  ids.product = await product('pai', { enableVariants: true, variantTypes: [ids.type] })

  const variant = async (option: number) =>
    (
      await payload.create({
        collection: 'variants',
        data: {
          product: ids.product,
          options: [option],
          inventory: 2,
          priceInBRLEnabled: true,
          priceInBRL: 990,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    ).id
  ids.variants = {
    live: await variant(ids.variantOptions.live),
    trashed: await variant(ids.variantOptions.trashed),
  }

  for (const collection of ['products', 'variants', 'variantOptions', 'variantTypes'] as const) {
    await toTrash(collection, ids[collection].trashed)
  }
})

afterAll(() => deleteDocsCreatedSince(startedAt))

const collections = ['products', 'variants', 'variantTypes', 'variantOptions'] as const

describe('lixeira fora da loja (quem não é admin)', () => {
  for (const collection of collections) {
    for (const [who, user] of readers) {
      const as = { overrideAccess: false, user: user as unknown as User } as const

      test(`${collection}, ${who}: busca com trash=true, pelo deletedAt e com rascunho não traz a lixeira`, async () => {
        const { live, trashed } = ids[collection]
        const where = { id: { in: [live, trashed] } }
        const all = await payload.find({ collection, where, trash: true, ...as })
        expect(all.docs.map((doc) => doc.id)).toEqual([live])

        const onlyTrash = await payload.find({
          collection,
          where: { and: [where, { deletedAt: { exists: true } }] },
          trash: true,
          ...as,
        })
        expect(onlyTrash.docs).toEqual([])

        const drafts = await payload.find({ collection, where, trash: true, draft: true, ...as })
        expect(drafts.docs.map((doc) => doc.id)).toEqual([live])
      })

      test(`${collection}, ${who}: id e contagem não acham a lixeira`, async () => {
        const { live, trashed } = ids[collection]
        const byId = await payload.findByID({
          collection,
          id: trashed,
          trash: true,
          disableErrors: true,
          ...as,
        })
        expect(byId).toBeNull()

        const counted = await payload.count({
          collection,
          where: { id: { in: [live, trashed] } },
          trash: true,
          ...as,
        })
        expect(counted.totalDocs).toBe(1)
      })
    }
  }

  test('junções: as opções do tipo e as variações do produto vêm sem a lixeira', async () => {
    for (const [, user] of readers) {
      const as = { overrideAccess: false, user: user as unknown as User } as const
      const type = await payload.findByID({
        collection: 'variantTypes',
        id: ids.type,
        depth: 0,
        joins: { options: { limit: 0 } },
        ...as,
      })
      expect(type.options?.docs).toEqual([ids.variantOptions.live])

      const product = await payload.findByID({
        collection: 'products',
        id: ids.product,
        depth: 0,
        joins: { variants: { limit: 0 } },
        ...as,
      })
      expect(product.variants?.docs).toEqual([ids.variants.live])
    }
  })

  test('relação para a lixeira some do documento (nunca o conteúdo dela)', async () => {
    const live = await payload.findByID({
      collection: 'variants',
      id: ids.variants.live,
      depth: 1,
      overrideAccess: false,
      user: null,
    })
    const [option] = live.options ?? []
    expect(typeof option).toBe('object')
    // Opção na lixeira lida por uma variação viva: só o id, sem rótulo nem valor.
    await toTrash('variantOptions', ids.variantOptions.live)
    const after = await payload.findByID({
      collection: 'variants',
      id: ids.variants.live,
      depth: 1,
      overrideAccess: false,
      user: null,
    })
    expect(typeof (after.options ?? [])[0]).not.toBe('object')
    await payload.update({
      collection: 'variantOptions',
      id: ids.variantOptions.live,
      data: { deletedAt: null },
      trash: true,
      context,
    })
  })
})

describe('coleção sem lixeira com a regra do publicado', () => {
  // As páginas (`pages`) não têm lixeira nem `deletedAt`: a condição da lixeira na regra delas
  // quebrava a consulta e derrubava a home para quem não é admin.
  test.each(readers)('%s lê as páginas publicadas sem erro', async (_name, user) => {
    const found = await payload.find({
      collection: 'pages',
      overrideAccess: false,
      user: user as User | null,
      depth: 0,
      limit: 1,
      context,
    })
    expect(Array.isArray(found.docs)).toBe(true)
  })
})

describe('admin vê a lixeira', () => {
  for (const collection of collections) {
    test(collection, async () => {
      const { live, trashed } = ids[collection]
      const as = { overrideAccess: false, user: admin as unknown as User } as const
      const all = await payload.find({
        collection,
        where: { id: { in: [live, trashed] } },
        trash: true,
        sort: 'id',
        ...as,
      })
      expect(all.docs.map((doc) => doc.id)).toEqual([live, trashed])
      const byId = await payload.findByID({ collection, id: trashed, trash: true, ...as })
      expect(byId.id).toBe(trashed)
    })
  }
})

describe('as regras', () => {
  const req = (user: unknown) => ({ req: { user } }) as never
  const outsideTrash = { deletedAt: { exists: false } }

  test('adminOrPublishedStatus (páginas, sem lixeira): admin tudo; o resto, publicado', () => {
    expect(adminOrPublishedStatus(req(admin))).toBe(true)
    for (const user of [customer, null]) {
      expect(adminOrPublishedStatus(req(user))).toEqual({ _status: { equals: 'published' } })
    }
  })

  test('adminOrPublishedOutsideTrash: admin tudo; o resto, publicado e fora da lixeira', () => {
    expect(adminOrPublishedOutsideTrash(req(admin))).toBe(true)
    for (const user of [customer, null]) {
      expect(adminOrPublishedOutsideTrash(req(user))).toEqual({
        and: [{ _status: { equals: 'published' } }, outsideTrash],
      })
    }
  })

  test('adminOrOutsideTrash: admin tudo; o resto, fora da lixeira', () => {
    expect(adminOrOutsideTrash(req(admin))).toBe(true)
    for (const user of [customer, null]) {
      expect(adminOrOutsideTrash(req(user))).toEqual(outsideTrash)
    }
  })
})
