import { revalidateTag } from 'next/cache'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { ICON_NAMES } from '@/components/ui/icon'
import { CATEGORIES } from '@/lib/categories'
import { CATEGORY_ICONS } from '@/lib/categoryIcons'
import config from '@/payload.config'
import { getCategories } from '@/lib/catalog/getCategories'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Ícones das categorias e a lista que o menu, a fileira da home e o rodapé leem
 * (`getCategories`), provados pela API local no banco de teste. O `next/cache`
 * vem simulado do `vitest.setup.ts`: `unstable_cache` é passagem direta e
 * `revalidateTag` é um `vi.fn()`.
 */
let payload: Payload
const startedAt = new Date()
const ts = startedAt.getTime()
const quiet = { disableRevalidate: true }

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

beforeEach(() => {
  vi.mocked(revalidateTag).mockClear()
})

describe('ícone de cada categoria', () => {
  test('as 8 categorias iniciais têm o ícone do protótipo', () => {
    expect(CATEGORY_ICONS).toEqual({
      Firmas: 'goblet',
      Pingentes: 'pendant',
      Aromaterapia: 'droplet',
      Pedrarias: 'gem',
      Naturais: 'leaf',
      Chaveiros: 'key',
      Velas: 'candle',
      Guias: 'beads',
    })
    expect(Object.keys(CATEGORY_ICONS)).toEqual([...CATEGORIES])
  })

  test('todo ícone de categoria existe no catálogo do Icon', () => {
    for (const icon of Object.values(CATEGORY_ICONS)) {
      expect(ICON_NAMES, icon).toContain(icon)
    }
  })
})

describe('getCategories: lista para menu, fileira e rodapé', () => {
  test('na ordem do cadastro, com o link da página da categoria e heptagrama quando não há ícone', async () => {
    const first = await payload.create({
      collection: 'categories',
      data: { title: `Pedrarias ${ts}`, slug: `pedrarias-${ts}`, icon: 'gem' },
      context: quiet,
    })
    const second = await payload.create({
      collection: 'categories',
      data: { title: `Sem ícone ${ts}`, slug: `sem-icone-${ts}` },
      context: quiet,
    })

    const ours = (await getCategories()).filter((c) => [first.id, second.id].includes(c.id))

    expect(ours).toEqual([
      {
        id: first.id,
        title: `Pedrarias ${ts}`,
        slug: `pedrarias-${ts}`,
        icon: 'gem',
        href: `/categoria/pedrarias-${ts}`,
      },
      {
        id: second.id,
        title: `Sem ícone ${ts}`,
        slug: `sem-icone-${ts}`,
        icon: 'heptagram',
        href: `/categoria/sem-icone-${ts}`,
      },
    ])
  })
})

describe('mudou categoria: a lista cacheada é revalidada', () => {
  test("criar, editar e apagar chamam revalidateTag('categories', 'max')", async () => {
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Revalida ${ts}`, slug: `revalida-${ts}` },
    })
    expect(revalidateTag).toHaveBeenLastCalledWith('categories', 'max')

    vi.mocked(revalidateTag).mockClear()
    await payload.update({ collection: 'categories', id: doc.id, data: { icon: 'leaf' } })
    expect(revalidateTag).toHaveBeenLastCalledWith('categories', 'max')

    vi.mocked(revalidateTag).mockClear()
    await payload.delete({ collection: 'categories', id: doc.id })
    expect(revalidateTag).toHaveBeenLastCalledWith('categories', 'max')
  })

  test('com context.disableRevalidate, não revalida', async () => {
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Quieta ${ts}`, slug: `quieta-${ts}` },
      context: quiet,
    })
    await payload.update({
      collection: 'categories',
      id: doc.id,
      data: { icon: 'key' },
      context: quiet,
    })
    await payload.delete({ collection: 'categories', id: doc.id, context: quiet })
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})
