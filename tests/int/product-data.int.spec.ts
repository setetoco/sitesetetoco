import { createLocalReq, getPayload, Payload } from 'payload'
import config from '@/payload.config'
import { seed } from '@/endpoints/seed'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Revalidation needs a running Next.js server; outside it there is no cache to purge.
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

let payload: Payload
const startedAt = new Date()

const titles = (docs: { title?: string | null }[]) => docs.map((doc) => doc.title).sort()

describe('product data model (seed)', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const req = await createLocalReq({}, payload)
    await seed({ payload, req })
  }, 300_000)

  // Removes what the seed created, including its images on Cloudinary.
  afterAll(() => deleteDocsCreatedSince(startedAt), 300_000)

  it('seeds the 8 store categories', async () => {
    const { docs } = await payload.find({ collection: 'categories', limit: 100 })
    expect(titles(docs)).toEqual(
      [
        'Aromaterapia',
        'Chaveiros',
        'Firmas',
        'Guias',
        'Naturais',
        'Pedrarias',
        'Pingentes',
        'Velas',
      ].sort(),
    )
  })

  it('seeds the 12 orixás with their sense', async () => {
    const { docs } = await payload.find({ collection: 'orixas', limit: 100 })
    expect(docs).toHaveLength(12)
    expect(docs.find((doc) => doc.title === 'Oxum')?.sense).toBe('Amor')
    expect(docs.find((doc) => doc.title === 'Iansã')?.sense).toBe('Lei e Tempo')
  })

  it('seeds the 3 purposes', async () => {
    const { docs } = await payload.find({ collection: 'purposes', limit: 100 })
    expect(titles(docs)).toEqual(['Congá', 'Iniciantes', 'Proteção'])
  })

  it('seeds the 3 materials and links them to the products', async () => {
    const { docs } = await payload.find({ collection: 'materials', limit: 100 })
    expect(titles(docs)).toEqual(['Miçanga', 'Parafina', 'Pedra natural'])
    const { docs: products } = await payload.find({ collection: 'products', depth: 1, limit: 100 })
    const linked = products.map((p) => (p.materials ?? []).map((m) => (typeof m === 'object' ? m.title : m)))
    expect(linked.map((m) => m.join(',')).sort()).toEqual(['Miçanga', 'Parafina'])
  })

  it('seeds media from local files with alt text in pt-BR, never the Payload example', async () => {
    const { docs } = await payload.find({ collection: 'media', limit: 100 })
    expect(docs.length).toBeGreaterThan(0)
    for (const media of docs) {
      expect(media.alt).not.toMatch(/payload|tshirt|hat|logo|unsplash/i)
      expect(media.alt).toMatch(/exemplo/i)
      expect(media.url).toContain('cloudinary')
    }
  })


  it('seeds 2 example products with shipping data and new relations', async () => {
    const { docs } = await payload.find({ collection: 'products', depth: 1, limit: 100 })
    expect(docs).toHaveLength(2)

    for (const product of docs) {
      expect(product.sku).toBeTruthy()
      expect(product.weight).toBeGreaterThan(0)
      expect(product.height).toBeGreaterThan(0)
      expect(product.width).toBeGreaterThan(0)
      expect(product.length).toBeGreaterThan(0)
      expect(product.orixas?.length).toBeGreaterThan(0)
      expect(product.purposes?.length).toBeGreaterThan(0)
    }

    const categoryTitles = docs.flatMap((product) =>
      (product.categories ?? []).map((category) =>
        typeof category === 'object' ? category.title : category,
      ),
    )
    expect(categoryTitles.sort()).toEqual(['Guias', 'Velas'])
  })

  it('gives every seeded variant its own SKU', async () => {
    const { docs } = await payload.find({ collection: 'variants', limit: 100 })
    expect(docs.length).toBeGreaterThan(0)

    const skus = docs.map((variant) => variant.sku)
    expect(skus.every(Boolean)).toBe(true)
    expect(new Set(skus).size).toBe(skus.length)
  })
})
