// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { Order } from 'mercadopago'
import {
  createLocalReq,
  getPayload,
  handleEndpoints,
  type Endpoint,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { MAX_JSON_BODY_BYTES } from '@/lib/http/readBody'
import {
  consumeLimit,
  LIMITS,
  NO_CLIENT_IP,
  resetRateLimiters,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import type { Cart } from '@/payload-types'
import config from '@/payload.config'
import { LOGIN } from '@/payments/mercadopago/initiate/attempt'
import { arrivalOf, guardInitiate } from '@/payments/mercadopago/initiateGuard'

import { BUYER_CPF, checkoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { FAKE_TURNSTILE_TOKEN } from '../helpers/fakeTurnstile'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'
import { sessionToken } from '../helpers/session'

/**
 * Teto de bytes no corpo do `POST /api/payments/mercadopago/initiate` (revisão da
 * rodada 11A): o plugin lê o JSON inteiro antes do nosso Zod, então o envelope
 * recusa com 413 antes de o plugin ler, com e sem `Content-Length`.
 */
const PATH = '/payments/mercadopago/initiate'
const URL = `http://localhost:3000/api${PATH}`
const TOO_LARGE = { error: true, status: 413, message: 'Dados de pagamento inválidos.' }
const JSON_HEADERS = { 'Content-Type': 'application/json' }

/** JSON válido com exatamente `bytes` (o JSON aceita espaços no fim). */
const padded = (body: unknown, bytes: number) => {
  const json = JSON.stringify(body)
  return json + ' '.repeat(bytes - Buffer.byteLength(json))
}

/**
 * Corpo sem `Content-Length`, entregue em pedaços de 1 KB, que conta quantos bytes
 * o servidor puxou e se ele desistiu de ler.
 */
function streamed(text: string) {
  const bytes = new TextEncoder().encode(text)
  const seen = { pulled: 0, cancelled: false }
  let offset = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) return controller.close()
      const chunk = bytes.subarray(offset, offset + 1024)
      offset += chunk.byteLength
      seen.pulled += chunk.byteLength
      controller.enqueue(chunk)
    },
    cancel() {
      seen.cancelled = true
    },
  })
  return { body, seen }
}

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request(URL, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...headers },
    body,
    // O Node exige para corpo em stream.
    duplex: 'half',
  } as RequestInit)

describe('envelope do endpoint initiate: teto de bytes antes de o plugin ler o corpo', () => {
  /** Handler do plugin falso: guarda o corpo que conseguiu ler, como o `addDataAndFileToRequest`. */
  function wrapped() {
    const read: string[] = []
    const inner: Endpoint = {
      path: PATH,
      method: 'post',
      handler: async (req) => {
        read.push((await req.text?.()) ?? '')
        return Response.json({ ok: true })
      },
    }
    const other: Endpoint = { path: '/outro', method: 'post', handler: inner.handler }
    const endpoints = guardInitiate({ endpoints: [other, inner] } as never).endpoints!
    return { read, other, inner, endpoint: endpoints.find((e) => e.path === PATH)!, endpoints }
  }
  /** A cliente logada (só compra quem tem conta, D-0036): sem ela, o envelope recusa antes do teto. */
  const CUSTOMER = { id: 1, roles: ['customer'] }
  const call = (endpoint: Endpoint, request: Request) =>
    endpoint.handler(Object.assign(request, { user: CUSTOMER }) as unknown as PayloadRequest)

  test('o teto é o das outras rotas da loja (16 KB) e só o initiate ganha o envelope', () => {
    const { endpoint, endpoints, other, inner } = wrapped()
    expect(MAX_JSON_BODY_BYTES).toBe(16_384)
    expect(endpoints).toHaveLength(2)
    expect(endpoints[0]).toBe(other)
    // O initiate foi trocado pelo envelope: outro handler, não o do plugin.
    expect(endpoint.handler).not.toBe(inner.handler)
  })

  test('Content-Length acima do teto → 413 sem puxar nenhum byte do corpo, plugin não chamado', async () => {
    const { endpoint, read } = wrapped()
    const { body, seen } = streamed(padded({ cartID: 1 }, 2048))
    const response = await call(
      endpoint,
      post(body, { 'Content-Length': `${MAX_JSON_BODY_BYTES + 1}` }),
    )
    expect(response.status).toBe(413)
    expect(await response.json()).toEqual(TOO_LARGE)
    expect(read).toEqual([])
    expect(seen.pulled).toBeLessThanOrEqual(2048)
    expect(seen.cancelled).toBe(true)
  })

  test.each([
    ['sem Content-Length', {}],
    ['com Content-Length que mente', { 'Content-Length': '100' }],
  ])(
    'corpo de 1 MB %s → 413, a leitura para logo depois do teto, plugin não chamado',
    async (_, headers) => {
      const { endpoint, read } = wrapped()
      const { body, seen } = streamed(padded({ cartID: 1 }, 1024 * 1024))
      const response = await call(endpoint, post(body, headers))
      expect(response.status).toBe(413)
      expect(await response.json()).toEqual(TOO_LARGE)
      expect(read).toEqual([])
      // Parou no teto (mais os pedaços que o stream adianta), longe do 1 MB.
      expect(seen.pulled).toBeLessThan(MAX_JSON_BODY_BYTES + 8 * 1024)
      expect(seen.cancelled).toBe(true)
    },
  )

  test('1 byte acima do teto → 413; exatamente o teto → o plugin lê o corpo inteiro', async () => {
    const { endpoint, read } = wrapped()
    const over = await call(endpoint, post(padded({ cartID: 1 }, MAX_JSON_BODY_BYTES + 1)))
    expect(over.status).toBe(413)
    expect(read).toEqual([])
    const exact = padded({ cartID: 1 }, MAX_JSON_BODY_BYTES)
    const response = await call(endpoint, post(streamed(exact).body))
    expect(response.status).toBe(200)
    expect(read).toEqual([exact])
  })

  test('marca a chegada antes de ler o corpo: o corte da tentativa conta dela', async () => {
    let arrived: number | undefined
    let readAt: number | undefined
    const inner: Endpoint = {
      path: PATH,
      method: 'post',
      handler: async (req) => {
        readAt = Date.now()
        arrived = arrivalOf(req, Number.POSITIVE_INFINITY)
        return Response.json({ ok: true })
      },
    }
    const [endpoint] = guardInitiate({ endpoints: [inner] } as never).endpoints!
    const before = Date.now()
    await endpoint!.handler({ data: {}, user: CUSTOMER } as unknown as PayloadRequest)
    expect(arrived).toBeGreaterThanOrEqual(before)
    expect(arrived).toBeLessThanOrEqual(readAt!)
  })

  test('pedido da Local API (sem corpo de rede, dados já em req.data) → segue para o plugin', async () => {
    const { endpoint, read } = wrapped()
    const response = await endpoint.handler({
      data: { cartID: 1 },
      user: CUSTOMER,
    } as unknown as PayloadRequest)
    expect(response.status).toBe(200)
    expect(read).toEqual([''])
  })

  test.each([
    ['sem endpoints', undefined],
    ['sem o initiate do Mercado Pago', [{ path: '/outro', method: 'post', handler: vi.fn() }]],
    ['com o initiate só em GET', [{ path: PATH, method: 'get', handler: vi.fn() }]],
  ])('%s → erro na subida (o teto não some calado)', (_, endpoints) => {
    expect(() => guardInitiate({ endpoints } as never)).toThrow(/initiate/)
  })

  test('o maior pedido válido (todo texto no limite, 3 bytes por caractere) cabe no teto com folga', () => {
    const wide = (n: number) => '€'.repeat(n)
    const { delivery } = checkoutData()
    const largest = {
      cartID: 2_147_483_647,
      secret: 'a'.repeat(40),
      currency: 'BRL',
      customerEmail: `${'a'.repeat(242)}@exemplo.com`,
      payment: {
        method: 'card',
        token: 'a'.repeat(200),
        paymentMethodID: 'a'.repeat(200),
        installments: 3,
        holderCpf: BUYER_CPF,
      },
      payer: { cpf: BUYER_CPF },
      contact: { name: wide(80), phone: '11987654321' },
      delivery: {
        ...delivery,
        street: wide(80),
        number: wide(10),
        complement: wide(80),
        district: wide(80),
        city: wide(80),
        recipient: wide(80),
        reference: wide(80),
      },
      shipping: { service: 'sedex', seenCents: 99_999_999 },
      seenProductsCents: 99_999_999,
      turnstileToken: 'a'.repeat(2048),
      deviceId: 'a'.repeat(200),
    }
    expect(Buffer.byteLength(JSON.stringify(largest))).toBeLessThan(MAX_JSON_BODY_BYTES / 2)
  })
})

describe('POST /api/payments/mercadopago/initiate de verdade (config da loja)', () => {
  let payload: Payload
  const startedAt = new Date()
  let cart: Cart
  /** A cliente logada (compra só com conta, D-0036): o carrinho é o da conta dela. */
  let token: string
  const savedToken = process.env.MERCADOPAGO_ACCESS_TOKEN

  beforeAll(async () => {
    payload = await getPayload({ config })
    const photo = await fakeMedia(payload, 'Foto do teto do corpo')
    const product = await payload.create({
      collection: 'products',
      data: {
        title: `Vela teto do corpo ${startedAt.getTime()}`,
        slug: `vela-teto-do-corpo-${startedAt.getTime()}`,
        gallery: [{ image: photo }],
        priceInBRLEnabled: true,
        priceInBRL: 5000,
        inventory: 5,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
    const email = `teto-do-corpo-${startedAt.getTime()}@exemplo.com.br`
    const password = 'senha-de-teste-123'
    const user = await payload.create({
      collection: 'users',
      data: { email, password, roles: ['customer'] },
      // Num banco sem contas, a 1ª viraria admin.
      context: { publicSignup: true },
    })
    token = await sessionToken(payload, { email, password })
    cart = await payload.create({
      collection: 'carts',
      data: { customer: user.id, items: [{ product: product.id, quantity: 1 }], currency: 'BRL' },
    })
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'TEST-sentinela-nao-real'
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = savedToken
    await deleteDocsCreatedSince(startedAt)
  })

  /** Um pedido de pagamento válido deste carrinho, como a tela manda. */
  const valid = () => {
    const { contact, delivery, shipping } = checkoutData()
    return {
      cartID: cart.id,
      currency: 'BRL',
      payment: { method: 'pix' },
      payer: { cpf: BUYER_CPF },
      contact,
      delivery,
      shipping: { service: shipping.service, seenCents: shipping.cents },
      seenProductsCents: 5000,
      turnstileToken: FAKE_TURNSTILE_TOKEN,
      click: crypto.randomUUID(),
    }
  }
  /** Rede e Mercado Pago vigiados: a Cloudflare falsa recusa o Turnstile, o MP nunca é chamado. */
  function watch() {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ success: false }))
    const created = vi.spyOn(Order.prototype, 'create')
    return { fetched, created }
  }
  const send = (body: BodyInit, headers: Record<string, string> = {}) =>
    handleEndpoints({ config, request: post(body, { Authorization: `JWT ${token}`, ...headers }) })

  test.each([
    ['sem Content-Length', {}],
    ['com Content-Length', { 'Content-Length': `${MAX_JSON_BODY_BYTES + 1}` }],
  ])(
    'pedido válido acima do teto %s → 413, sem Turnstile, sem gateway, sem transação',
    async (_, headers) => {
      const { fetched, created } = watch()
      const response = await send(streamed(padded(valid(), MAX_JSON_BODY_BYTES + 1)).body, headers)
      expect(response.status).toBe(413)
      expect(await response.json()).toEqual(TOO_LARGE)
      expect(fetched).not.toHaveBeenCalled()
      expect(created).not.toHaveBeenCalled()
      const { totalDocs } = await payload.count({
        collection: 'transactions',
        where: { cart: { equals: cart.id } },
      })
      expect(totalDocs).toBe(0)
    },
  )

  test('o mesmo pedido dentro do teto → segue: o plugin lê o corpo e o pagamento chega ao Turnstile', async () => {
    const { fetched, created } = watch()
    const response = await send(padded(valid(), MAX_JSON_BODY_BYTES))
    expect(response.status).toBe(200)
    // Passou pelo teto, pelo plugin (carrinho da conta logada), pela conta e pelo Zod.
    expect(await response.json()).toMatchObject({ error: true, status: 403, code: 'turnstile' })
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(created).not.toHaveBeenCalled()
  })

  // A sessão que cai no meio da compra (o cookie vencido, a saída noutra aba ou noutro aparelho):
  // sem conta, o plugin nem acha o carrinho da conta (o `findByID` dele confere o acesso) e
  // respondia 403 sem o formato do pagamento, e a tela mostrava "Tente de novo" para sempre, sem
  // pedir o login (achado do e2e da sessão vencida, parte 7). O envelope recusa antes, com o
  // `login` que a tela entende (volta à Entrega, que pede o login).
  test.each([
    ['sem o cabeçalho de login', {}],
    ['com um login que não vale mais', { Authorization: 'JWT token-que-nao-vale' }],
  ])(
    'sem conta (%s), com o carrinho da conta → 401 `login` no formato do pagamento, antes do plugin, do Turnstile e do MP; nada criado',
    async (_, headers) => {
      const { fetched, created } = watch()
      const response = await handleEndpoints({
        config,
        request: post(JSON.stringify(valid()), headers),
      })
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({
        error: true,
        status: 401,
        message: LOGIN,
        code: 'login',
      })
      expect(fetched).not.toHaveBeenCalled()
      expect(created).not.toHaveBeenCalled()
      const { totalDocs } = await payload.count({
        collection: 'transactions',
        where: { cart: { equals: cart.id } },
      })
      expect(totalDocs).toBe(0)
    },
  )

  /** Os limites ligados só neste teste, com a tabela limpa depois. */
  async function withLimits(run: () => Promise<void>) {
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    resetRateLimiters()
    try {
      await run()
    } finally {
      vi.unstubAllEnvs()
      resetRateLimiters()
      await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
    }
  }

  test('sem conta ou de outro site: só o contador de fora do IP; passou dele → 429 no formato do pagamento, e a cliente logada no mesmo IP segue (P-2078)', async () => {
    await withLimits(async () => {
      const { fetched, created } = watch()
      const ip = { 'x-forwarded-for': '192.0.2.77' }
      const foreign = {
        ...ip,
        'Sec-Fetch-Site': 'cross-site',
        Origin: 'https://outro-site.example',
      }
      for (let i = 0; i < LIMITS.paymentPix.points; i++) {
        const anon = await handleEndpoints({ config, request: post(JSON.stringify({}), foreign) })
        expect(anon.status).toBe(401)
      }
      const blocked = await handleEndpoints({ config, request: post(JSON.stringify({}), ip) })
      expect(blocked.status).toBe(429)
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
      expect(blocked.headers.get('cache-control')).toBe('no-store')
      expect(await blocked.json()).toEqual({ error: true, status: 429, message: TOO_MANY_REQUESTS })
      expect(created).not.toHaveBeenCalled()
      // A cliente logada no mesmo IP não perdeu a vez: chega ao Turnstile (recusado aqui).
      const mine = await send(JSON.stringify(valid()), ip)
      expect(mine.status).not.toBe(429)
      expect(await mine.json()).toMatchObject({ code: 'turnstile' })
      expect(fetched).toHaveBeenCalledTimes(1)
    })
  })

  test('logada: o limite por IP de cada meio conta depois do login, antes do Turnstile e do MP; o Pix e o cartão contam à parte', async () => {
    await withLimits(async () => {
      const { fetched, created } = watch()
      const ip = { 'x-forwarded-for': '192.0.2.80' }
      // O Pix do IP gasto até o último: o pedido seguinte da cliente passa, o outro não.
      for (let i = 0; i < LIMITS.paymentPix.points - 1; i++) {
        await consumeLimit(payload, 'paymentPix', new Headers(ip))
      }
      expect(await (await send(JSON.stringify(valid()), ip)).json()).toMatchObject({
        code: 'turnstile',
      })
      const blocked = await send(JSON.stringify(valid()), ip)
      expect(await blocked.json()).toEqual({ error: true, status: 429, message: TOO_MANY_REQUESTS })
      expect(blocked.headers.get('retry-after')).not.toBeNull()
      expect(fetched).toHaveBeenCalledTimes(1)
      // O cartão no mesmo IP tem o contador dele, de 20.
      expect(LIMITS.paymentCard.points).toBe(20)
      for (let i = 0; i < LIMITS.paymentCard.points; i++) {
        await consumeLimit(payload, 'paymentCard', new Headers(ip))
      }
      const card = {
        ...valid(),
        payment: {
          method: 'card',
          token: 'tok',
          paymentMethodID: 'visa',
          installments: 1,
          holderCpf: BUYER_CPF,
        },
      }
      expect(await (await send(JSON.stringify(card), ip)).json()).toEqual({
        error: true,
        status: 429,
        message: TOO_MANY_REQUESTS,
      })
      expect(fetched).toHaveBeenCalledTimes(1)
      expect(created).not.toHaveBeenCalled()
      // Outro IP segue para o plugin.
      expect(
        await (await send(JSON.stringify(valid()), { 'x-forwarded-for': '192.0.2.78' })).json(),
      ).toMatchObject({ code: 'turnstile' })
    })
  })

  // A cliente logada que o plugin recusa antes do adaptador (corpo grande, carrinho de outra
  // conta, corpo torto) também conta: o limite geral da `/api`, antes de ler o corpo.
  test('logada: o limite geral da `/api` conta antes de ler o corpo; cheio, 429 no formato do pagamento', async () => {
    await withLimits(async () => {
      const { fetched, created } = watch()
      const ip = { 'x-forwarded-for': '192.0.2.81' }
      for (let i = 0; i < LIMITS.api.points - 1; i++) {
        await consumeLimit(payload, 'api', new Headers(ip))
      }
      const big = await send(streamed(padded(valid(), MAX_JSON_BODY_BYTES + 1)).body, ip)
      expect(big.status).toBe(413)
      const blocked = await send(JSON.stringify(valid()), ip)
      expect(blocked.status).toBe(429)
      expect(blocked.headers.get('retry-after')).not.toBeNull()
      expect(await blocked.json()).toEqual({ error: true, status: 429, message: TOO_MANY_REQUESTS })
      expect(fetched).not.toHaveBeenCalled()
      expect(created).not.toHaveBeenCalled()
    })
  })

  test('loja no ar sem o IP do cliente → 503 sem cache, antes do Turnstile e do MP (P-1136)', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('TRUSTED_IP_HEADER', 'cf-connecting-ip')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://www.setetoco.com.br')
    resetRateLimiters()
    try {
      const { fetched, created } = watch()
      // O `x-forwarded-for` não vale quando a hospedagem diz qual é o cabeçalho confiável.
      const noIp = { 'x-forwarded-for': '192.0.2.79' }
      // Sem conta: no envelope, antes do corpo.
      const anon = await handleEndpoints({ config, request: post(JSON.stringify({}), noIp) })
      expect(anon.status).toBe(503)
      expect(anon.headers.get('cache-control')).toBe('no-store')
      expect(await anon.json()).toEqual({ error: true, status: 503, message: NO_CLIENT_IP })
      // Logada: no limite do meio, no formato do pagamento, antes do Turnstile e do MP.
      const blocked = await send(JSON.stringify(valid()), noIp)
      expect(blocked.headers.get('cache-control')).toBe('no-store')
      expect(await blocked.json()).toEqual({ error: true, status: 503, message: NO_CLIENT_IP })
      expect(fetched).not.toHaveBeenCalled()
      expect(created).not.toHaveBeenCalled()
      // Com o IP, segue para o plugin.
      const ok = await send(JSON.stringify({}), { 'cf-connecting-ip': '192.0.2.79' })
      expect(ok.status).not.toBe(503)
    } finally {
      vi.unstubAllEnvs()
      resetRateLimiters()
      await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
      // O aviso `sem-ip` que a recusa pôs na fila: outro arquivo que rode a fila não o manda.
      await clearPaymentJobs(payload)
    }
  })

  test('Local API: createLocalReq continua passando pelo envelope', async () => {
    const endpoint = (await config).endpoints.find((e) => e.path === PATH && e.method === 'post')!
    const req = Object.assign(await createLocalReq({}, payload), { data: {} })
    const response = await endpoint.handler(req)
    // Sem e-mail: a recusa é do plugin, não do teto.
    expect(response.status).toBe(400)
  })
})
