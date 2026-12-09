// @vitest-environment node
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { resetRateLimiters } from '@/lib/rateLimit'
import config from '@/payload.config'
import type { Cart, User } from '@/payload-types'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Muitos "Adicionar" ao mesmo tempo no mesmo carrinho (clique repetido, robô). Cada edição
 * segura uma conexão do banco com a linha do carrinho travada (`lockCartEdits.ts`). Se quem
 * tem a trava precisasse de outra conexão (uma leitura fora da transação), as que esperam a
 * trava ocupariam todas e a loja inteira pararia. Mais pedidos que conexões: todos terminam.
 */
let payload: Payload
const startedAt = new Date()
let customer: User
let productId: number

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload)
  productId = (
    await payload.create({
      collection: 'products',
      data: {
        gallery: [{ image }],
        title: 'Vela de concorrência',
        slug: `concorrencia-${Date.now()}`,
        _status: 'published',
        ...shippingData(),
        inventory: 500,
        priceInBRLEnabled: true,
        priceInBRL: 1000,
      },
    })
  ).id
  // O admin nasce antes: num banco vazio o primeiro usuário vira admin.
  const user = (roles: User['roles']) =>
    payload.create({
      collection: 'users',
      data: {
        email: `concorrencia-${Date.now()}-${Math.random()}@exemplo.com.br`,
        password: 'senha-de-teste',
        roles,
      },
    })
  await user(['admin'])
  customer = await user(['customer'])
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('carrinho: muitas edições ao mesmo tempo', () => {
  test('a conexão do banco tem limite e prazo para chegar', () => {
    const options = (payload.db as unknown as PostgresAdapter).pool.options
    expect(options.max).toBeGreaterThan(0)
    expect(options.connectionTimeoutMillis).toBeGreaterThan(0)
  })

  const addConcurrently = async (headers?: Headers) => {
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        items: [{ product: productId, quantity: 1 }],
        currency: 'BRL',
      },
    })
    const addItem = (payload.collections.carts.config.endpoints || []).find(
      (e) => e.path === '/:id/add-item' && e.method === 'post',
    )!
    const max = (payload.db as unknown as PostgresAdapter).pool.options.max ?? 10
    const count = max + 4
    const add = async () => {
      const req: PayloadRequest = await createLocalReq({ user: customer }, payload)
      req.payloadAPI = 'REST'
      if (headers) req.headers = headers
      Object.assign(req, {
        routeParams: { id: String(cart.id) },
        data: { item: { product: productId }, quantity: 1 },
      })
      return (await addItem.handler(req)).status
    }
    let timer: NodeJS.Timeout | undefined
    const stuck = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('travou: as edições não terminaram')), 20_000)
    })
    try {
      const statuses = await Promise.race([Promise.all(Array.from({ length: count }, add)), stuck])
      expect(statuses).toEqual(Array(count).fill(200))
    } finally {
      clearTimeout(timer)
    }
    const saved = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: cart.id } },
    })
    expect(saved?.items?.map((i) => i.quantity)).toEqual([1 + count])
    expect(saved?.subtotal).toBe(1000 * (1 + count))
  }

  test(
    'mais "Adicionar" que conexões do banco → todos terminam e somam',
    () => addConcurrently(),
    60_000,
  )

  test('com o limite por IP ligado: o contador não disputa as conexões da loja', async () => {
    // O limite do carrinho conta dentro da transação de quem tem a trava. Se ele usasse o pool
    // da loja, esperaria uma conexão presa pelos que aguardam a trava: 10 s parado por edição.
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    resetRateLimiters()
    try {
      const started = Date.now()
      await addConcurrently(new Headers({ 'x-forwarded-for': `203.0.113.${Date.now() % 250}` }))
      expect(Date.now() - started).toBeLessThan(8_000)
    } finally {
      vi.unstubAllEnvs()
      resetRateLimiters()
    }
  }, 60_000)
})
