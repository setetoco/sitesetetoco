import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { slugifyPt } from '@/fields/slug'
import config from '@/payload.config'

import { backfillCatalogSlugs } from '../../scripts/backfill-catalog-slugs'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

/**
 * Listas do catálogo (Orixás, Finalidades, Materiais) ganham endereço na loja
 * (slug), gerado do nome como nas categorias: é ele que vai na URL dos filtros
 * (`?linha=ogum`). Provado pela API local no banco de teste.
 */
let payload: Payload
const startedAt = new Date()
const ts = startedAt.getTime()
const context = { disableRevalidate: true }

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

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('slug nas listas do catálogo', () => {
  test('Orixá: slug gerado do nome, sem acento', async () => {
    const title = `Oxóssi de teste ${ts}`
    const doc = await payload.create({ collection: 'orixas', data: { title }, context })
    expect(doc.slug).toBe(slugifyPt(title))
  })

  test('Material: idem', async () => {
    const doc = await payload.create({
      collection: 'materials',
      data: { title: `Pedra natural ${ts}` },
      context,
    })
    expect(doc.slug).toBe(`pedra-natural-${ts}`)
  })

  test('Finalidade: idem', async () => {
    const doc = await payload.create({
      collection: 'purposes',
      data: { title: `Proteção ${ts}` },
      context,
    })
    expect(doc.slug).toBe(`protecao-${ts}`)
  })

  test('dois com o mesmo slug: erro de validação no slug', async () => {
    await payload.create({ collection: 'materials', data: { title: `Cristal ${ts}` }, context })
    expect(
      await invalidFields(
        payload.create({
          collection: 'materials',
          data: { title: `Crístal ${ts}`, slug: `cristal-${ts}` },
          context,
        }),
      ),
    ).toEqual(['slug'])
  })

  test('backfill: linha antiga sem slug ganha o slug do nome; slug existente fica', async () => {
    const title = `Vela de Iansã ${ts}`
    const old = await payload.create({ collection: 'materials', data: { title }, context })
    // como uma linha de antes do campo: slug nulo direto no banco, sem validação
    await payload.db.updateOne({ collection: 'materials', id: old.id, data: { slug: null } })
    const kept = await payload.create({
      collection: 'materials',
      data: { title: `Barro ${ts}`, slug: `meu-barro-${ts}` },
      context,
    })

    const counts = await backfillCatalogSlugs(payload)

    expect(counts.materials).toBeGreaterThanOrEqual(1)
    const [after, untouched] = await Promise.all(
      [old.id, kept.id].map((id) => payload.findByID({ collection: 'materials', id, depth: 0 })),
    )
    expect(after.slug).toBe(slugifyPt(title))
    expect(untouched.slug).toBe(`meu-barro-${ts}`)
  })
})
