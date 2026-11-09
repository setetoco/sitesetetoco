import { cleanup, render, screen } from '@testing-library/react'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

import { ChipDemo } from '@/app/(app)/design-system/_sections/Demos'
import { CATEGORIES } from '@/lib/categories'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'

afterEach(cleanup)

describe('categorias reais da loja', () => {
  test('as 8 categorias, na ordem do cadastro', () => {
    expect(CATEGORIES).toEqual([
      'Firmas',
      'Pingentes',
      'Aromaterapia',
      'Pedrarias',
      'Naturais',
      'Chaveiros',
      'Velas',
      'Guias',
    ])
  })

  test('os chips do /design-system usam só as categorias reais', () => {
    render(<ChipDemo />)
    const labels = screen.getAllByRole('button').map((b) => b.textContent)
    expect(labels).toEqual([...CATEGORIES])
  })
})

/**
 * Descrição curta da categoria: aparece embaixo do título da página da
 * categoria e no Google, então tem no máximo 160 caracteres. Provado pela API
 * local no banco de teste.
 */
describe('descrição da categoria', () => {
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

  test('com 160 caracteres: salva', async () => {
    const description = 'a'.repeat(160)
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Velas de teste ${ts}`, slug: `velas-de-teste-${ts}`, description },
      context,
    })
    expect(doc.description).toBe(description)
  })

  test('com 160 caracteres acentuados (pré-compostos): salva (o limite conta caracteres, não bytes)', async () => {
    const description = 'ção'.repeat(53) + 'a'
    expect(description).toHaveLength(160)
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Pedras de teste ${ts}`, slug: `pedras-de-teste-${ts}`, description },
      context,
    })
    expect(doc.description).toBe(description)
  })

  test('com 161 caracteres: erro no campo da descrição', async () => {
    expect(
      await invalidFields(
        payload.create({
          collection: 'categories',
          data: {
            title: `Guias de teste ${ts}`,
            slug: `guias-de-teste-${ts}`,
            description: 'a'.repeat(161),
          },
          context,
        }),
      ),
    ).toEqual(['description'])
  })

  test('sem descrição: salva', async () => {
    const doc = await payload.create({
      collection: 'categories',
      data: { title: `Firmas de teste ${ts}`, slug: `firmas-de-teste-${ts}` },
      context,
    })
    expect(doc.description ?? null).toBeNull()
  })
})
