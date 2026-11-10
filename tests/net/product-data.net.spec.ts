// @vitest-environment node
// A detecção de tipo do arquivo (file-type) não roda no jsdom; upload é coisa do servidor.
import { createLocalReq, getPayload, Payload } from 'payload'
import config from '@/payload.config'
import { seed } from '@/endpoints/seed'
import { catalogProducts, materials, purposes } from '@/endpoints/seed/catalogProducts'
import { PAGE_SIZE } from '@/lib/catalog/query'
import { deleteDocsCreatedSince } from '../helpers/cleanup'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Revalidation needs a running Next.js server; outside it there is no cache to purge.
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

let payload: Payload
const startedAt = new Date()

const titles = (docs: { title?: string | null }[]) => docs.map((doc) => doc.title).sort()

/**
 * Os dois produtos de exemplo que `src/endpoints/seed/index.ts` cria à mão (a vela e a
 * guia) e, derivados de `catalogProducts`, os provisórios que enchem o catálogo
 * (mais de 12 em Guias: paginação). Mudou o seed, muda aqui junto.
 */
const BASE_PRODUCTS = [
  { title: 'Vela de 7 dias branca', category: 'Velas', material: 'Parafina' },
  { title: 'Guia de miçangas', category: 'Guias', material: 'Miçanga' },
]
const SEEDED_PRODUCTS = [...BASE_PRODUCTS, ...catalogProducts]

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
    expect(titles(docs)).toEqual([...purposes].sort())
  })

  it('semeia os 3 materiais e liga um a cada produto', async () => {
    const { docs } = await payload.find({ collection: 'materials', limit: 100 })
    expect(titles(docs)).toEqual(['Miçanga', 'Parafina', 'Pedra natural'])
    expect(titles(docs)).toEqual([...materials].sort())

    const { docs: products } = await payload.find({ collection: 'products', depth: 1, limit: 100 })
    const linked = products.map((p) => ({
      title: p.title,
      material: (p.materials ?? []).map((m) => (typeof m === 'object' ? m.title : m)).join(','),
    }))
    const expected = SEEDED_PRODUCTS.map(({ title, material }) => ({ title, material }))
    const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title)
    expect(linked.sort(byTitle)).toEqual(expected.sort(byTitle))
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

  it('semeia a vela, a guia e os provisórios do catálogo, publicados, com dados de envio e relações', async () => {
    const { docs } = await payload.find({ collection: 'products', depth: 1, limit: 100 })
    expect(titles(docs)).toEqual(SEEDED_PRODUCTS.map((p) => p.title).sort())

    for (const product of docs) {
      expect(product._status).toBe('published')
      expect(product.sku).toBeTruthy()
      expect(product.weight).toBeGreaterThan(0)
      expect(product.height).toBeGreaterThan(0)
      expect(product.width).toBeGreaterThan(0)
      expect(product.length).toBeGreaterThan(0)
      expect(product.orixas?.length).toBeGreaterThan(0)
      expect(product.purposes?.length).toBeGreaterThan(0)
      expect(product.gallery?.length).toBeGreaterThan(0)
    }
    // SKU único por produto (as variações têm o teste próprio, abaixo).
    expect(new Set(docs.map((p) => p.sku)).size).toBe(docs.length)

    const categoryTitles = docs.flatMap((product) =>
      (product.categories ?? []).map((category) =>
        typeof category === 'object' ? category.title : category,
      ),
    )
    expect(categoryTitles.sort()).toEqual(SEEDED_PRODUCTS.map((p) => p.category).sort())
    // Guias passa de uma página do catálogo (12 por página): é o que prova a paginação.
    expect(categoryTitles.filter((title) => title === 'Guias').length).toBeGreaterThan(PAGE_SIZE)
  })

  it('cada variação semeada tem SKU próprio', async () => {
    const { docs } = await payload.find({ collection: 'variants', limit: 100 })
    expect(docs.length).toBeGreaterThan(0)

    const skus = docs.map((variant) => variant.sku)
    expect(skus.every(Boolean)).toBe(true)
    expect(new Set(skus).size).toBe(skus.length)
  })
})
