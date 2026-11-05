import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { Header } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * A limpeza dos testes apaga as categorias que o teste criou. Se o cabeçalho
 * tinha submenu delas, o banco deixa a categoria null (ON DELETE SET NULL): um
 * cabeçalho que não salva mais ("Escolha a categoria deste menu."). Foi o que
 * quebrava o `afterAll` do `home-seed.int` depois do `test:net` (seed completo).
 */

const context = { disableRevalidate: true }
const strip = ({ id: _id, createdAt: _c, updatedAt: _u, ...data }: Header) => data

let payload: Payload
let before: Header

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  before = await payload.findGlobal({ slug: 'header', depth: 0 })
})

afterAll(async () => {
  await payload.updateGlobal({ slug: 'header', data: strip(before), context })
})

describe('deleteDocsCreatedSince × cabeçalho', () => {
  test('apagar a categoria de teste tira o submenu dela do cabeçalho, que segue salvando', async () => {
    const since = new Date()
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const category = await payload.create({
      collection: 'categories',
      data: { title: `Limpeza ${stamp}`, slug: `limpeza-${stamp}` },
      context,
    })
    await payload.updateGlobal({
      slug: 'header',
      data: {
        megaMenus: [
          ...(before.megaMenus ?? []),
          {
            category: category.id,
            columns: [
              {
                title: 'Por linha',
                links: [{ link: { type: 'custom', url: '/shop', label: 'Tudo' } }],
              },
            ],
            isExample: false,
          },
        ],
      },
      context,
    })

    await deleteDocsCreatedSince(since)

    const after = await payload.findGlobal({ slug: 'header', depth: 0 })
    expect((after.megaMenus ?? []).map((m) => m.category)).toEqual(
      (before.megaMenus ?? []).map((m) => m.category),
    )
    await expect(
      payload.updateGlobal({ slug: 'header', data: strip(after), context }),
    ).resolves.toBeTruthy()
  }, 60_000)
})
