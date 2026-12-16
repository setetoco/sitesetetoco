// @vitest-environment node
import { REST_GET, REST_POST } from '@payloadcms/next/routes'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { withApiGuard } from '@/lib/http/apiGuard'
import {
  MAX_QUERY_CHARS,
  MAX_READ_LIMIT,
  OWNER_READ_MAX,
  ownerReadArgs,
  READ_TOO_LARGE,
} from '@/lib/http/readCaps'
import config from '@/payload.config'
import { releaseStuckJobs } from '@/payments/jobs/paymentCheck'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * P-1137: as leituras da `/api` pela rota de verdade (a do Next, com o guarda da loja na frente).
 * Quem não é admin não pede tudo de uma vez (`limit=0`, `pagination=false`, junção sem limite),
 * nem profundidade acima de 2, nem busca longa; também no `POST` que o Payload lê como `GET`.
 * O admin lê tudo; a cliente lê todos os próprios endereços (o provider do plugin pede assim).
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
let adminToken = ''
let customerToken = ''
let customerCart = 0
let typeId = 0
let productId = 0

const GET = withApiGuard(REST_GET(config))
const POST = withApiGuard(REST_POST(config))

const read = async (
  path: string,
  { token, method = 'GET', body, headers = {} }: ReadOptions = {},
) => {
  const url = new URL(`http://localhost:3000${path}`)
  const handler = method === 'GET' ? GET : POST
  const response = await handler(
    new Request(url, {
      method,
      headers: {
        'x-forwarded-for': '198.51.100.77',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
        ...headers,
      },
      body,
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
type ReadOptions = {
  token?: string
  method?: 'GET' | 'POST'
  body?: string
  headers?: Record<string, string>
}

const expectRefused = (res: Awaited<ReturnType<typeof read>>) => {
  expect(res.status).toBe(400)
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(res.json).toEqual({ errors: [{ message: READ_TOO_LARGE }] })
}

beforeAll(async () => {
  payload = await getPayload({ config })
  const context = { disableRevalidate: true }
  const image = await fakeMedia(payload, 'Foto das leituras da API')
  for (let i = 0; i < 3; i++) {
    productId = (
      await payload.create({
        collection: 'products',
        data: {
          title: `Guia ${i} leituras ${stamp}`,
          slug: `guia-${i}-leituras-${stamp}`,
          gallery: [{ image }],
          priceInBRLEnabled: true,
          priceInBRL: 1_000,
          inventory: 10,
          _status: 'published',
          ...shippingData(),
        },
        context,
      })
    ).id
  }
  typeId = (
    await payload.create({
      collection: 'variantTypes',
      data: { label: `Cor ${stamp}`, name: `cor-leituras-${stamp}` },
    })
  ).id
  // Num banco vazio o 1º usuário vira admin: o admin nasce antes.
  const adminEmail = `admin-leituras-${stamp}@exemplo.com.br`
  await payload.create({
    collection: 'users',
    data: { email: adminEmail, password: 'senha-de-teste-longa', roles: ['admin'] },
  })
  adminToken = (
    await payload.login({
      collection: 'users',
      data: { email: adminEmail, password: 'senha-de-teste-longa' },
    })
  ).token!
  const email = `leituras-${stamp}@exemplo.com.br`
  const customer = await payload.create({
    collection: 'users',
    data: { email, password: 'senha-de-teste', roles: ['customer'], _verified: true } as never,
  })
  customerToken = (
    await payload.login({ collection: 'users', data: { email, password: 'senha-de-teste' } })
  ).token!
  for (let i = 0; i < MAX_READ_LIMIT + 2; i++) {
    await payload.create({
      collection: 'addresses',
      data: {
        customer: customer.id,
        firstName: 'Maria',
        lastName: `Silva ${i}`,
        addressLine1: `Rua das Flores, ${i}`,
        city: 'São Paulo',
        state: 'SP',
        postalCode: '01001-000',
        country: 'BR',
      } as never,
    })
  }
  customerCart = (
    await payload.create({
      collection: 'carts',
      data: {
        customer: customer.id,
        currency: 'BRL',
        items: [{ product: productId, quantity: 1 }],
      },
    })
  ).id
}, 120_000)

afterAll(() => deleteDocsCreatedSince(startedAt))

describe('quem não é admin não lê além do teto', () => {
  test.each([
    ['limit=0', '/api/products?limit=0'],
    ['limit acima de 100', `/api/products?limit=${MAX_READ_LIMIT + 1}`],
    ['limit=0 em lista', '/api/products?limit[]=0'],
    ['limit negativo', '/api/products?limit=-1'],
    ['pagination=false', '/api/products?pagination=false'],
    ['depth 3', '/api/products?depth=3'],
    ['depth repetido', '/api/products?depth=1&depth=9'],
    ['depth com fração', '/api/products?depth=1.5'],
    ['page negativa', '/api/products?page=-1'],
    ['junção sem limite', '/api/variantTypes?joins[options][limit]=0'],
    ['junção acima de 100', `/api/variantTypes?joins[options][limit]=${MAX_READ_LIMIT + 1}`],
    ['junção com limite 0 em lista', '/api/variantTypes?joins[options][limit][]=0'],
    ['id com depth alto', '/api/products/1?depth=5'],
    ['global com depth alto', '/api/globals/header?depth=5'],
    ['busca longa', `/api/products?where[title][like]=${'a'.repeat(MAX_QUERY_CHARS)}`],
  ])('visitante, %s → 400 sem cache', async (_name, path) => {
    expectRefused(await read(path))
  })

  // Revisão de segurança da parte 6: uma conta grátis criaria milhares de carrinhos e os leria
  // todos de uma vez, com os produtos, até faltar memória. Só os endereços têm a leitura livre.
  test.each([
    ['carrinhos, limit=0', '/api/carts?limit=0&depth=2'],
    ['carrinhos, pagination=false', '/api/carts?pagination=false'],
    ['pedidos, limit=0', '/api/orders?limit=0'],
  ])('a cliente, nos próprios %s → 400', async (_name, path) => {
    expectRefused(await read(path, { token: customerToken }))
  })

  test('a leitura livre dos endereços nunca passa do teto de linhas', () => {
    expect(ownerReadArgs({ limit: 0, pagination: false })).toEqual({
      limit: OWNER_READ_MAX,
      pagination: false,
    })
    expect(ownerReadArgs({ limit: '0' })).toEqual({ limit: OWNER_READ_MAX })
    expect(ownerReadArgs({ limit: OWNER_READ_MAX + 1 })).toEqual({ limit: OWNER_READ_MAX })
    expect(ownerReadArgs({ pagination: 'false' })).toEqual({
      pagination: 'false',
      limit: OWNER_READ_MAX,
    })
    expect(ownerReadArgs({ limit: 5 })).toEqual({ limit: 5 })
    expect(ownerReadArgs({ depth: 0 })).toEqual({ depth: 0 })
  })

  test('a cliente também: a própria conta com depth alto', async () => {
    expectRefused(await read('/api/users/me?depth=3', { token: customerToken }))
  })

  test('POST que vira GET (formulário): o corpo é a busca, e o teto vale', async () => {
    const override = {
      'x-payload-http-method-override': 'GET',
      'content-type': 'application/x-www-form-urlencoded',
    }
    expectRefused(
      await read('/api/products', { method: 'POST', headers: override, body: 'limit=0' }),
    )
    expectRefused(
      await read('/api/products', {
        method: 'POST',
        headers: {
          ...override,
          'x-payload-http-method-override': '',
          'x-http-method-override': 'GET',
        },
        body: 'depth=9',
      }),
    )
    const ok = await read('/api/products', { method: 'POST', headers: override, body: 'limit=2' })
    expect(ok.status).toBe(200)
    expect(ok.json.docs).toHaveLength(2)
  })

  test('POST que vira GET com corpo JSON: o teto vale no que a rota lê do corpo', async () => {
    const json = { 'x-payload-http-method-override': 'GET', 'content-type': 'application/json' }
    for (const [path, body] of [
      [`/api/products/${productId}`, { depth: 10 }],
      [`/api/products/${productId}`, { joins: { variants: { limit: 0 } } }],
      ['/api/globals/header', { depth: 10 }],
    ] as const) {
      expectRefused(await read(path, { method: 'POST', headers: json, body: JSON.stringify(body) }))
    }
    const ok = await read(`/api/products/${productId}`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ depth: 1 }),
    })
    expect(ok.status).toBe(200)
  })

  test('global com depth escondido depois de 1.000 partes vazias (o qs para de ler; a rota, não)', async () => {
    expectRefused(await read(`/api/globals/header?${'&'.repeat(1000)}depth=10`))
  })

  test('dentro do teto: lê normalmente', async () => {
    for (const path of [
      `/api/products?limit=${MAX_READ_LIMIT}&depth=2`,
      '/api/products?pagination=true&page=1',
      '/api/products?depth=0&joins=false',
      `/api/variantTypes?joins[options][limit]=10&where[id][equals]=${typeId}`,
      '/api/globals/header?depth=1',
    ]) {
      expect((await read(path)).status, path).toBe(200)
    }
  })
})

describe('o que a loja e o admin pedem segue igual', () => {
  test('a cliente lê todos os próprios endereços, como o provider do plugin pede', async () => {
    const res = await read('/api/addresses?depth=0&limit=0&pagination=false', {
      token: customerToken,
    })
    expect(res.status).toBe(200)
    expect(res.json.docs).toHaveLength(MAX_READ_LIMIT + 2)
  })

  test('com mais endereços que o teto, a leitura livre para no teto (nunca todos)', async () => {
    const me = await read('/api/users/me?depth=0', { token: customerToken })
    const { totalDocs: have } = await payload.count({
      collection: 'addresses',
      where: { customer: { equals: me.json.user.id } },
    })
    for (let i = have; i <= OWNER_READ_MAX; i++) {
      await payload.create({
        collection: 'addresses',
        data: {
          customer: me.json.user.id,
          firstName: 'Maria',
          lastName: `Silva ${i}`,
          addressLine1: `Rua das Flores, ${i}`,
          city: 'São Paulo',
          state: 'SP',
          postalCode: '01001-000',
          country: 'BR',
        } as never,
      })
    }
    for (const query of ['limit=0&pagination=false', `limit=${OWNER_READ_MAX + 50}`]) {
      const res = await read(`/api/addresses?depth=0&${query}`, { token: customerToken })
      expect(res.status, query).toBe(200)
      expect(res.json.docs, query).toHaveLength(OWNER_READ_MAX)
    }
  }, 60_000)

  test('a cliente lê a conta e o carrinho como o provider (profundidade 2, população)', async () => {
    const me = await read('/api/users/me?depth=0&select[id]=true&select[cart]=true', {
      token: customerToken,
    })
    expect(me.status).toBe(200)
    const cart = await read(
      `/api/carts/${customerCart}?depth=2&select[items]=true&populate[products][title]=true&populate[variants][options]=true`,
      { token: customerToken },
    )
    expect(cart.status).toBe(200)
    expect(cart.json.id).toBe(customerCart)
    expect(cart.json.items[0].product.title).toMatch(/leituras/)
  })

  test('a população de relação da mesma coleção (link de página para página) não é recusada', async () => {
    const context = { disableRevalidate: true }
    const target = await payload.create({
      collection: 'pages',
      data: {
        title: `Destino ${stamp}`,
        slug: `destino-${stamp}`,
        hero: { type: 'none' },
        _status: 'published',
      },
      context,
    })
    const page = await payload.create({
      collection: 'pages',
      data: {
        title: `Origem ${stamp}`,
        slug: `origem-${stamp}`,
        hero: {
          type: 'none',
          links: [
            {
              link: {
                type: 'reference',
                label: 'Ver',
                reference: { relationTo: 'pages', value: target.id },
              },
            },
          ],
        },
        _status: 'published',
      },
      context,
    })
    // A leitura da página ligada é outra operação em `pages` (a rota), com `pagination: false`:
    // só a 1ª operação do pedido (a da cliente) passa pelo teto.
    const res = await read(`/api/pages?where[id][equals]=${page.id}&depth=1`)
    expect(res.status).toBe(200)
    expect(res.json.docs[0].hero.links[0].link.reference.value.id).toBe(target.id)
  })

  test('o teto é da coleção da rota: a população das relações não herda a busca', async () => {
    // Os próprios carrinhos, todos de uma vez, com o produto de cada linha: a leitura do produto
    // (outra coleção, sem a folga) roda com a mesma busca e não pode ser recusada por ela.
    const res = await read(`/api/carts?limit=${MAX_READ_LIMIT}&depth=1`, { token: customerToken })
    expect(res.status).toBe(200)
    expect(res.json.docs[0].items[0].product.id).toBe(productId)
  })

  test('admin: tudo de uma vez, profundidade alta, junção sem limite', async () => {
    for (const path of [
      '/api/products?limit=0&pagination=false&depth=5',
      '/api/addresses?limit=0&pagination=false',
      '/api/variantTypes?joins[options][limit]=0',
      '/api/globals/header?depth=5',
      `/api/products?where[title][like]=${'a'.repeat(MAX_QUERY_CHARS)}`,
    ]) {
      expect((await read(path, { token: adminToken })).status, path).toBe(200)
    }
  })

  test('paginação desligada com limite de 1 a 100: lê só esse tanto (sem contar o total)', async () => {
    const res = await read('/api/products?limit=2&pagination=false')
    expect(res.status).toBe(200)
    expect(res.json.docs).toHaveLength(2)
  })

  // O agendador da fila (`GET /api/payload-jobs/run` com o segredo) solta as tarefas presas com a
  // Local API no pedido da rota (`releaseStuckJobs`: `pagination: false`, `limit: 50`).
  test('a Local API dentro de um pedido da rota (o agendador da fila) não é recusada', async () => {
    const req = await createLocalReq({}, payload)
    req.payloadAPI = 'REST'
    req.routeParams = { collection: 'payload-jobs' }
    await expect(releaseStuckJobs(req)).resolves.toBeUndefined()
    // Sem limite nenhum: também (é o servidor, não a busca do pedido).
    const other = await createLocalReq({}, payload)
    other.payloadAPI = 'REST'
    other.routeParams = { collection: 'products' }
    const all = await payload.find({ collection: 'products', pagination: false, req: other })
    expect(all.docs.length).toBeGreaterThanOrEqual(3)
  })

  test('a Local API (o servidor da loja) não passa pelo teto, mesmo com a rota marcada', async () => {
    const req = await createLocalReq({}, payload)
    req.routeParams = { collection: 'products' }
    const all = await payload.find({
      collection: 'products',
      limit: 0,
      pagination: false,
      depth: 3,
      overrideAccess: false,
      req,
    })
    expect(all.docs.length).toBeGreaterThanOrEqual(3)
  })
})
