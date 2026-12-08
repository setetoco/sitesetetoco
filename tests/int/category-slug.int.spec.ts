import { getPayload, ValidationError, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { getCategorySlug } from '@/lib/catalog/getCategorySlug'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Etapa 7, tarefa 13: no banco de teste, o id da categoria do link antigo
 * (`/shop?category=<id>`) vira o slug dela. O banco é compartilhado: o slug
 * leva o carimbo do teste.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let category: number

beforeAll(async () => {
  payload = await getPayload({ config })
  category = (
    await payload.create({
      collection: 'categories',
      data: { title: `Categoria busca ${stamp}`, slug: `categoria-busca-${stamp}` },
      context: { disableRevalidate: true },
    })
  ).id
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('getCategorySlug (link antigo /shop?category=<id>)', () => {
  test('id da categoria → slug; id inexistente → null', async () => {
    expect(await getCategorySlug(category)).toBe(`categoria-busca-${stamp}`)
    expect(await getCategorySlug(2_000_000_000)).toBeNull()
  })
})

describe('nome da categoria', () => {
  test('único, como nas outras listas do catálogo: o segundo igual é recusado no nome', async () => {
    const title = `Categoria única ${stamp}`
    await payload.create({
      collection: 'categories',
      data: { title, slug: `categoria-unica-${stamp}` },
      context: { disableRevalidate: true },
    })
    const error = await payload
      .create({
        collection: 'categories',
        data: { title, slug: `categoria-unica-2-${stamp}` },
        context: { disableRevalidate: true },
      })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).data.errors.map((e) => e.path)).toEqual(['title'])
  })
})
