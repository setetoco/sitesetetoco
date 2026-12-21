// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { REST_PATCH, REST_POST } from '@payloadcms/next/routes'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { JOIN_TIMEOUT_MS } from '@/components/Cart/useJoinGuestCart'
import { normalizeLines } from '@/collections/Carts/normalizeCartItems'
import { MAX_CART_BODY_BYTES, withApiGuard } from '@/lib/http/apiGuard'
import { CART_FULL, MAX_STOCK_IDS } from '@/lib/cart/rules'
import {
  JOIN_LOCK_TIMEOUT_MS,
  JOIN_SERVER_TIMEOUT_MS,
  mergeGuestCart,
} from '@/lib/cart/mergeGuestCart'
import {
  consumeLimit,
  LIMITS,
  resetRateLimiters,
  storedKey,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * P-1134, P-2016, P-1169: o carrinho pela `/api` de verdade (a mesma rota do Next, com o guarda
 * da loja na frente). O limite `cart` conta pelo IP do pedido também nas rotas de item do plugin
 * com o segredo do convidado no corpo (antes, todos os convidados numa chave só, `sem-ip`); no
 * máximo 50 linhas em todo caminho de escrita, antes de consultar preço ou estoque; o id do
 * produto como texto não abre linha repetida; sem a cópia do Payload.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const products: number[] = []
let customer: User
let customerToken = ''

const POST = withApiGuard(REST_POST(config))
const PATCH = withApiGuard(REST_PATCH(config))
let n = 0
const freshIp = () => `198.51.100.${(++n % 250) + 1}`

const call = async (
  handler: typeof POST,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const url = new URL(`http://localhost:3000${path}`)
  const response = await handler(
    new Request(url, {
      method: handler === PATCH ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug: url.pathname.split('/').slice(2) }) },
  )
  const text = await response.text()
  return {
    status: response.status,
    headers: response.headers,
    json: text ? JSON.parse(text) : null,
  }
}

const db = () => (payload.db as unknown as PostgresAdapter).drizzle
/**
 * As linhas dos limites. As marcas de "uma vez só" (`firstInWindow`) ficam na mesma tabela e
 * outros arquivos de teste as gravam ao mesmo tempo, no mesmo banco: não são limites e saem daqui.
 */
const limitRows = async () =>
  (
    await db().execute(
      sql`select key, points from rate_limits where key not like 'otherPixQueued:%' and key not like 'paymentAlert:%'`,
    )
  ).rows as {
    key: string
    points: number
  }[]

/** Carrinho de convidado novo pela API, com 1 item: o id e o segredo, como o provider guarda. */
const guestCart = async (ip: string, items = [{ product: products[0], quantity: 1 }]) => {
  const { status, json } = await call(
    POST,
    '/api/carts',
    { items, currency: 'BRL' },
    { 'x-forwarded-for': ip },
  )
  expect(status).toBe(201)
  return { id: json.doc.id as number, secret: json.doc.secret as string }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload, 'Foto dos limites do carrinho')
  for (let i = 0; i < MAX_STOCK_IDS + 1; i++) {
    const product = await payload.create({
      collection: 'products',
      data: {
        title: `Vela ${i} limites ${stamp}`,
        slug: `vela-${i}-limites-${stamp}`,
        gallery: [{ image }],
        priceInBRLEnabled: true,
        priceInBRL: 100 + i,
        inventory: 1_000,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    products.push(product.id)
  }
  const email = `limites-${stamp}@exemplo.com.br`
  // Num banco vazio o 1º usuário vira admin: o admin nasce antes.
  await payload.create({
    collection: 'users',
    data: {
      email: `admin-limites-${stamp}@exemplo.com.br`,
      password: 'senha-de-teste-longa',
      roles: ['admin'],
    },
  })
  customer = await payload.create({
    collection: 'users',
    data: { email, password: 'senha-de-teste', roles: ['customer'], _verified: true } as never,
  })
  customerToken = (
    await payload.login({
      collection: 'users',
      data: { email, password: 'senha-de-teste' },
    })
  ).token!
  // Linhas de limite que outra suíte deixou no banco (o `test:perf` conta pedidos de verdade) não
  // entram na conta do 1º teste: o `afterEach` só limpa depois de cada um.
  await db().execute(sql`delete from rate_limits`)
}, 120_000)

afterEach(async () => {
  vi.unstubAllEnvs()
  resetRateLimiters()
  await db().execute(sql`delete from rate_limits`)
})
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('limite do carrinho pelo IP do pedido', () => {
  test('a rota de item do convidado (segredo no corpo) conta no IP dele, nunca numa chave só', async () => {
    const ip = freshIp()
    const cart = await guestCart(ip)
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const added = await call(
      POST,
      `/api/carts/${cart.id}/add-item`,
      { item: { product: products[1] }, quantity: 1, secret: cart.secret },
      { 'x-forwarded-for': ip },
    )
    expect(added.status).toBe(200)
    const rows = await limitRows()
    // 1 ponto só, no IP de quem pediu, e no limite do carrinho (não no geral nem em `sem-ip`).
    expect(rows).toEqual([{ key: storedKey(payload, 'cart', ip), points: 1 }])
  })

  test('convidados de 2 IPs não se barram; o 121º pedido do mesmo IP recebe 429 sem cache', async () => {
    const [a, b] = [freshIp(), freshIp()]
    const cartA = await guestCart(a)
    const cartB = await guestCart(b)
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    // O IP A gasta o limite inteiro (contado direto, sem 120 gravações).
    for (let i = 0; i < LIMITS.cart.points; i++) {
      await consumeLimit(payload, 'cart', new Headers({ 'x-forwarded-for': a }))
    }
    const edit = (cart: typeof cartA, ip: string) =>
      call(
        POST,
        `/api/carts/${cart.id}/add-item`,
        { item: { product: products[2] }, quantity: 1, secret: cart.secret },
        { 'x-forwarded-for': ip },
      )
    const blocked = await edit(cartA, a)
    expect(blocked.status).toBe(429)
    expect(blocked.json).toEqual({ errors: [{ message: TOO_MANY_REQUESTS }] })
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(blocked.headers.get('cache-control')).toBe('no-store')
    expect((await edit(cartB, b)).status).toBe(200)
    // O geral (`api`) não foi gasto pelo carrinho: as outras escritas do IP A seguem.
    expect((await limitRows()).some((row) => row.key.startsWith('api:'))).toBe(false)
  })

  test('a cliente logada gasta 1 ponto por edição, no IP dela', async () => {
    const ip = freshIp()
    const cart = await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        items: [{ product: products[0], quantity: 1 }],
        currency: 'BRL',
      },
    })
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const added = await call(
      POST,
      `/api/carts/${cart.id}/add-item`,
      { item: { product: products[3] }, quantity: 1 },
      { 'x-forwarded-for': ip, Authorization: `JWT ${customerToken}` },
    )
    expect(added.status).toBe(200)
    expect(await limitRows()).toEqual([{ key: storedKey(payload, 'cart', ip), points: 1 }])
  })

  test('o caminho escrito de outro jeito (`/api/%63arts`) também é o carrinho', async () => {
    const ip = freshIp()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const response = await POST(
      new Request('http://localhost:3000/api/%63arts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ items: [], currency: 'BRL' }),
      }),
      { params: Promise.resolve({ slug: ['carts'] }) },
    )
    await response.body?.cancel()
    expect((await limitRows()).map((row) => row.key)).toEqual([storedKey(payload, 'cart', ip)])
  })

  test('corpo acima de 16 KB → 413 sem chegar ao Payload', async () => {
    const big = { items: [], currency: 'BRL', note: 'x'.repeat(MAX_CART_BODY_BYTES) }
    const { status } = await call(POST, '/api/carts', big, { 'x-forwarded-for': freshIp() })
    expect(status).toBe(413)
  })
})

describe('no máximo 50 linhas, antes de consultar preço ou estoque', () => {
  const lines = (count: number) =>
    products.slice(0, count).map((product) => ({ product, quantity: 1 }))

  /** Conta as consultas ao banco de produtos e variações durante `run`. */
  const countingReads = async (run: () => Promise<unknown>) => {
    const spies = [vi.spyOn(payload, 'find'), vi.spyOn(payload, 'findByID')]
    try {
      await run()
      return spies.reduce(
        (total, spy) =>
          total +
          spy.mock.calls.filter(([args]) =>
            ['products', 'variants'].includes((args as { collection: string }).collection),
          ).length,
        0,
      )
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  }

  test('carrinho de 50 produtos: estoque e subtotal certos, numa leitura por coleção', async () => {
    let created: Awaited<ReturnType<typeof call>> | undefined
    const reads = await countingReads(async () => {
      created = await call(
        POST,
        '/api/carts?depth=0',
        { items: lines(MAX_STOCK_IDS), currency: 'BRL' },
        { 'x-forwarded-for': freshIp() },
      )
    })
    expect(created!.status).toBe(201)
    // 100 + 101 + … + 149
    expect(created!.json.doc.subtotal).toBe(
      Array.from({ length: MAX_STOCK_IDS }, (_, i) => 100 + i).reduce((a, b) => a + b),
    )
    // Estoque, subtotal e a validação das relações do Payload: 1 leitura cada, não 1 por linha.
    expect(reads).toBeLessThanOrEqual(3)
  })

  test('a 51ª linha é recusada na criação, sem consulta de preço ou estoque', async () => {
    let refused: Awaited<ReturnType<typeof call>> | undefined
    const reads = await countingReads(async () => {
      refused = await call(
        POST,
        '/api/carts',
        { items: lines(MAX_STOCK_IDS + 1), currency: 'BRL' },
        { 'x-forwarded-for': freshIp() },
      )
    })
    expect(refused!.status).toBe(400)
    expect(JSON.stringify(refused!.json)).toContain(CART_FULL)
    expect(reads).toBe(0)
  })

  test('300 linhas do mesmo produto viram 1 (o id como texto também)', async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      product: i % 2 ? products[0] : String(products[0]),
      quantity: 1,
    }))
    const created = await call(
      POST,
      '/api/carts',
      { items: many, currency: 'BRL' },
      { 'x-forwarded-for': freshIp() },
    )
    expect(created.status).toBe(201)
    expect(created.json.doc.items).toHaveLength(1)
    expect(created.json.doc.items[0].quantity).toBe(300)
  })

  test('add-item com o id como texto soma na linha que existe, e a 51ª é recusada', async () => {
    const ip = freshIp()
    const cart = await guestCart(ip, lines(MAX_STOCK_IDS))
    const add = (product: unknown) =>
      call(
        POST,
        `/api/carts/${cart.id}/add-item`,
        { item: { product }, quantity: 1, secret: cart.secret },
        { 'x-forwarded-for': ip },
      )
    const same = await add(String(products[0]))
    expect(same.status).toBe(200)
    expect(same.json.cart.items).toHaveLength(MAX_STOCK_IDS)
    expect(same.json.cart.items[0].quantity).toBe(2)

    let refused: Awaited<ReturnType<typeof call>> | undefined
    const reads = await countingReads(async () => {
      refused = await add(String(products[MAX_STOCK_IDS]))
    })
    expect(refused!.status).toBe(400)
    expect(JSON.stringify(refused!.json)).toContain(CART_FULL)
    expect(reads).toBe(0)
  })

  test('PATCH com 51 linhas e PATCH em lote: recusados, nada muda', async () => {
    const ip = freshIp()
    const cart = await guestCart(ip)
    const patched = await call(
      PATCH,
      `/api/carts/${cart.id}`,
      { items: lines(MAX_STOCK_IDS + 1) },
      { 'x-forwarded-for': ip, 'x-cart-secret': cart.secret },
    )
    expect(patched.status).toBe(400)
    const many = await call(
      PATCH,
      `/api/carts?where[id][equals]=${cart.id}`,
      { items: lines(MAX_STOCK_IDS + 1) },
      { 'x-forwarded-for': ip, 'x-cart-secret': cart.secret },
    )
    expect(many.status).toBeGreaterThanOrEqual(400)
    const saved = await payload.findByID({ collection: 'carts', id: cart.id, depth: 0 })
    expect(saved.items).toHaveLength(1)
  })

  test('a junção do login nunca passa de 50 e não consulta o estoque de quem fica de fora', async () => {
    const account = await payload.create({
      collection: 'carts',
      data: { customer: customer.id, items: lines(MAX_STOCK_IDS), currency: 'BRL' },
    })
    const guest = await payload.create({
      collection: 'carts',
      data: {
        items: products.slice(MAX_STOCK_IDS).map((product) => ({ product, quantity: 1 })),
        currency: 'BRL',
      },
    })
    let result: Awaited<ReturnType<typeof mergeGuestCart>> | undefined
    const reads = await countingReads(async () => {
      result = await mergeGuestCart(payload, customer, guest.id, guest.secret!)
    })
    expect(result).toMatchObject({ status: 'ok', cartID: account.id, adjusted: true })
    const saved = await payload.findByID({ collection: 'carts', id: account.id, depth: 0 })
    expect(saved.items).toHaveLength(MAX_STOCK_IDS)
    // Só a gravação da conta (subtotal e validação das relações): o produto que ficou de fora
    // não teve o estoque lido.
    expect(reads).toBeLessThanOrEqual(2)
    await payload.delete({ collection: 'carts', id: account.id })
  })

  test('a cópia do Payload está desligada', async () => {
    const ip = freshIp()
    const cart = await guestCart(ip)
    const copy = await call(
      POST,
      `/api/carts/${cart.id}/duplicate`,
      {},
      { 'x-forwarded-for': ip, 'x-cart-secret': cart.secret },
    )
    expect(copy.status).toBeGreaterThanOrEqual(400)
    expect(payload.collections.carts.config.disableDuplicate).toBe(true)
    const { totalDocs } = await payload.count({
      collection: 'carts',
      where: { createdAt: { greater_than_equal: startedAt.toISOString() } },
    })
    const again = await payload.count({
      collection: 'carts',
      where: { id: { greater_than: cart.id } },
    })
    expect(totalDocs).toBeGreaterThan(0)
    expect(again.totalDocs).toBe(0)
  })
})

describe('normalizeLines', () => {
  test('id em número, uma linha por produto e variação, a 1ª linha fica com o id dela', () => {
    expect(
      normalizeLines([
        { id: 'a', product: 7, quantity: 1 },
        { id: 'b', product: '7', quantity: 2 },
        { id: 'c', product: { id: 7 }, variant: '9', quantity: 1 },
        { id: 'd', product: 7, variant: 9, quantity: 3 },
      ]),
    ).toEqual([
      { id: 'a', product: 7, quantity: 3 },
      { id: 'c', product: 7, variant: 9, quantity: 4 },
    ])
  })

  test('linha com quantidade que não vale não soma com nada (o guarda a recusa)', () => {
    const bad = { product: 7, quantity: -2 }
    expect(normalizeLines([{ product: 7, quantity: 5 }, bad])).toEqual([
      { product: 7, quantity: 5 },
      bad,
    ])
  })

  test('id que não é de banco segue como veio (a validação o recusa)', () => {
    expect(normalizeLines([{ product: 'abc', quantity: 1 }])).toEqual([
      { product: 'abc', quantity: 1 },
    ])
  })
})

describe('junção do login com prazo de trava (P-1169)', () => {
  test('o prazo do banco é menor que o da tela', () => {
    expect(JOIN_LOCK_TIMEOUT_MS).toBeLessThan(JOIN_TIMEOUT_MS)
    // o da junção inteira também, com folga para a rota e a rede (P-1176)
    expect(JOIN_LOCK_TIMEOUT_MS).toBeLessThanOrEqual(JOIN_SERVER_TIMEOUT_MS)
    expect(JOIN_SERVER_TIMEOUT_MS).toBeLessThanOrEqual(JOIN_TIMEOUT_MS - 2_000)
  })

  // P-1176: a junção que passa do prazo do servidor (banco lento depois das travas) não grava:
  // a tela, que já desistiu, nunca diz "não conseguimos" de uma junção feita.
  test('a junção que passa do prazo do servidor antes de gravar: desfaz tudo e dá erro', async () => {
    const guest = await payload.create({
      collection: 'carts',
      data: { items: [{ product: products[0], quantity: 1 }], currency: 'BRL' },
    })
    // O relógio pula o prazo inteiro no meio da junção (depois das travas).
    const realNow = Date.now.bind(Date)
    let skew = 0
    const now = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew)
    const count = payload.count.bind(payload)
    const counting = vi.spyOn(payload, 'count').mockImplementation(async (args) => {
      skew = JOIN_SERVER_TIMEOUT_MS + 1
      return count(args)
    })
    try {
      await expect(mergeGuestCart(payload, customer, guest.id, guest.secret!)).rejects.toThrow()
    } finally {
      counting.mockRestore()
      now.mockRestore()
    }
    const after = await payload.findByID({ collection: 'carts', id: guest.id, depth: 0 })
    expect(after.customer ?? null).toBeNull()
    expect(after.items).toHaveLength(1)
  })

  test('com o carrinho travado por outro, desiste no prazo, sem juntar', async () => {
    const guest = await payload.create({
      collection: 'carts',
      data: { items: [{ product: products[0], quantity: 1 }], currency: 'BRL' },
    })
    // Outra conexão segura a linha do carrinho do convidado (como um pagamento em curso).
    const pool = (payload.db as unknown as PostgresAdapter).pool
    const holder = await pool.connect()
    try {
      await holder.query('begin')
      await holder.query('select id from carts where id = $1 for update', [guest.id])
      const started = Date.now()
      await expect(mergeGuestCart(payload, customer, guest.id, guest.secret!)).rejects.toThrow()
      const waited = Date.now() - started
      expect(waited).toBeGreaterThanOrEqual(JOIN_LOCK_TIMEOUT_MS - 500)
      expect(waited).toBeLessThan(JOIN_TIMEOUT_MS)
    } finally {
      await holder.query('rollback')
      holder.release()
    }
    const after = await payload.findByID({ collection: 'carts', id: guest.id, depth: 0 })
    expect(after.customer ?? null).toBeNull()
  }, 30_000)

  test('o prazo vale para as travas juntas: conta e carrinho presos um depois do outro', async () => {
    const guest = await payload.create({
      collection: 'carts',
      data: { items: [{ product: products[0], quantity: 1 }], currency: 'BRL' },
    })
    const pool = (payload.db as unknown as PostgresAdapter).pool
    const account = await pool.connect()
    const cart = await pool.connect()
    try {
      // A conta fica presa 5 s (outra junção); o carrinho, o tempo todo (um pagamento).
      await account.query('begin')
      await account.query('select id from users where id = $1 for update', [customer.id])
      await cart.query('begin')
      await cart.query('select id from carts where id = $1 for update', [guest.id])
      const release = setTimeout(() => void account.query('rollback'), 5_000)
      const started = Date.now()
      await expect(mergeGuestCart(payload, customer, guest.id, guest.secret!)).rejects.toThrow()
      clearTimeout(release)
      const waited = Date.now() - started
      // Por trava, seriam 5 s + 8 s: passaria do prazo da tela.
      expect(waited).toBeLessThan(JOIN_LOCK_TIMEOUT_MS + 500)
      expect(waited).toBeLessThan(JOIN_TIMEOUT_MS)
    } finally {
      await account.query('rollback').catch(() => undefined)
      await cart.query('rollback')
      account.release()
      cart.release()
    }
    const after = await payload.findByID({ collection: 'carts', id: guest.id, depth: 0 })
    expect(after.customer ?? null).toBeNull()
  }, 30_000)
})
