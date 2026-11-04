// @vitest-environment node
// A detecção de tipo do arquivo (file-type) não roda no jsdom; upload é coisa do servidor.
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

describe('modelo de dados do seed', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const req = await createLocalReq({}, payload)
    await seed({ payload, req })
  }, 300_000)

  // Removes what the seed created, including its images on Cloudinary.
  afterAll(() => deleteDocsCreatedSince(startedAt), 300_000)

  it('semeia as 8 categorias da loja', async () => {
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

  it('semeia os 12 orixás com o sentido', async () => {
    const { docs } = await payload.find({ collection: 'orixas', limit: 100 })
    expect(docs).toHaveLength(12)
    expect(docs.find((doc) => doc.title === 'Oxum')?.sense).toBe('Amor')
    expect(docs.find((doc) => doc.title === 'Iansã')?.sense).toBe('Lei e Tempo')
  })

  it('semeia as 3 finalidades', async () => {
    const { docs } = await payload.find({ collection: 'purposes', limit: 100 })
    expect(titles(docs)).toEqual(['Congá', 'Iniciantes', 'Proteção'])
  })

  it('semeia os 3 materiais e liga aos produtos', async () => {
    const { docs } = await payload.find({ collection: 'materials', limit: 100 })
    expect(titles(docs)).toEqual(['Miçanga', 'Parafina', 'Pedra natural'])
    const { docs: products } = await payload.find({ collection: 'products', depth: 1, limit: 100 })
    const linked = products.map((p) =>
      (p.materials ?? []).map((m) => (typeof m === 'object' ? m.title : m)),
    )
    expect(linked.map((m) => m.join(',')).sort()).toEqual(['Miçanga', 'Parafina'])
  })

  it('semeia mídia de arquivos locais com alt em pt-BR, nunca o exemplo do Payload', async () => {
    const { docs } = await payload.find({ collection: 'media', limit: 100 })
    expect(docs.length).toBeGreaterThan(0)
    for (const media of docs) {
      expect(media.alt).not.toMatch(/payload|tshirt|hat|logo|unsplash/i)
      expect(media.alt).toMatch(/exemplo/i)
      expect(media.url).toContain('cloudinary')
    }
  })

  it('semeia 2 produtos de exemplo com dados de envio e relações', async () => {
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

  it('cada variação semeada tem SKU próprio', async () => {
    const { docs } = await payload.find({ collection: 'variants', limit: 100 })
    expect(docs.length).toBeGreaterThan(0)

    const skus = docs.map((variant) => variant.sku)
    expect(skus.every(Boolean)).toBe(true)
    expect(new Set(skus).size).toBe(skus.length)
  })
})
