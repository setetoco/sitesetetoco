// @vitest-environment node
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import * as route from '@/app/(app)/carrinho/frete/route'
import { MAX_STOCK_IDS } from '@/lib/cart/rules'
import { saoPauloDayKey } from '@/lib/locale'
import { resetRateLimiters } from '@/lib/rateLimit'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type { Shipping as ShippingDoc } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { shippingData } from '../helpers/shippingData'

/**
 * Etapa 10, tarefa 8: a casca HTTP da cotação (`POST /carrinho/frete`):
 * validação do pedido, status, `Cache-Control: no-store`, só POST. A regra
 * está em tests/int/shipping-quote.int.spec.ts. Variáveis do Melhor Envio
 * falsas (nenhum teste lê o `.env`) e `fetch` falso: sem rede.
 */

/** O Payload que não abre (o banco fora quando o servidor sobe), só no teste que liga. */
const opening = vi.hoisted(() => ({ fails: false }))
vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    getPayload: (...args: Parameters<typeof actual.getPayload>) =>
      opening.fails
        ? Promise.reject(new Error('cannot connect to Postgres'))
        : actual.getPayload(...args),
  }
})

let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const context = { disableRevalidate: true }
let before: ShippingDoc
let published: number
let draft: number

const CEP = '01310930'
const VIACEP = 'http://viacep.teste'
const ME = 'http://melhorenvio.teste'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const service = (id: number) => ({
  id,
  name: id === 1 ? 'PAC' : 'SEDEX',
  price: id === 1 ? '18.27' : '9.94',
  delivery_range: { min: id === 1 ? 5 : 1, max: id === 1 ? 7 : 2 },
})

type Handler = () => Response
let viaCep: Handler
let melhorEnvio: Handler
const fetchSpy = vi.fn<typeof fetch>(async (url) => {
  const href = String(url)
  if (href.startsWith(VIACEP)) return viaCep()
  if (href.startsWith(ME)) return melhorEnvio()
  throw new Error(`URL inesperada no teste: ${href}`)
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  route.POST(
    new Request('http://localhost/carrinho/frete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

const sellable = () => [{ produto: published, quantidade: 1 }]

/** Teto do corpo da cotação (16 KB, `MAX_JSON_BODY_BYTES`, o teto que a rota usa). */
const MAX_BODY = 16_384

/** Pedido válido com espaços no fim até ter `bytes` bytes (o JSON aceita o espaço). */
function paddedBody(bytes: number) {
  const body = JSON.stringify({ cep: CEP, itens: sellable() })
  return body + ' '.repeat(bytes - Buffer.byteLength(body))
}

/** O corpo que a rota mandou ao Melhor Envio. */
function melhorEnvioBody() {
  const call = fetchSpy.mock.calls.find(([url]) => String(url).startsWith(ME))
  return JSON.parse(String(call?.[1]?.body)) as {
    to: { postal_code: string }
    products: Record<string, unknown>[]
  }
}

const deleteShippingRow = () => {
  const adapter = payload.db as unknown as PostgresAdapter
  return adapter.drizzle.delete(adapter.tables.shipping!)
}

beforeAll(async () => {
  payload = await getPayload({ config })
  before = await payload.findGlobal({ slug: 'shipping', depth: 0, overrideAccess: true })
  await payload.updateGlobal({
    slug: 'shipping',
    data: { originCep: '09010000', handlingDays: 1, services: ['pac', 'sedex'] },
  })
  const photo = await fakeMedia(payload, 'Foto da rota de frete')
  const product = async (name: string, status: 'published' | 'draft') =>
    (
      await payload.create({
        collection: 'products',
        data: {
          title: `Vela ${name} rota frete ${stamp}`,
          slug: `${name}-rota-frete-${stamp}`,
          gallery: [{ image: photo }],
          priceInBRLEnabled: true,
          priceInBRL: 2990,
          inventory: 4,
          _status: status,
          ...shippingData(),
        },
        context,
      })
    ).id
  published = await product('publicada', 'published')
  draft = await product('rascunho', 'draft')
})

beforeEach(() => {
  viaCep = () => json({ cep: '01310-930', localidade: 'São Paulo', uf: 'SP' })
  melhorEnvio = () => json([service(1), service(2)])
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
  vi.stubEnv('MELHOR_ENVIO_ENV', 'sandbox')
  vi.stubEnv('MELHOR_ENVIO_TOKEN', 'tok-falso')
  vi.stubEnv('MELHOR_ENVIO_CONTACT_EMAIL', 'contato@exemplo.com.br')
  vi.stubEnv('MELHOR_ENVIO_BASE_URL', ME)
  vi.stubEnv('VIACEP_BASE_URL', VIACEP)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

afterAll(async () => {
  if (!before.createdAt) await deleteShippingRow()
  else {
    const { originCep, handlingDays, services } = before
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  }
  await deleteDocsCreatedSince(startedAt)
})

describe('POST /carrinho/frete', () => {
  test('só POST', () => {
    expect(Object.keys(route)).toEqual(['POST'])
  })

  // Como nas outras rotas que uma página de fora não deve chamar (`fromForeignSite`, D-0052).
  test.each([
    ['outro site (Sec-Fetch-Site: cross-site)', { 'Sec-Fetch-Site': 'cross-site' }],
    ['um subdomínio (Sec-Fetch-Site: same-site)', { 'Sec-Fetch-Site': 'same-site' }],
    ['outra origem, sem Sec-Fetch-Site', { Origin: 'https://outro-site.exemplo' }],
  ])('pedido de %s → 403, sem cache e sem chamar ninguém', async (_, headers) => {
    const response = await post({ cep: CEP, itens: sellable() }, headers)
    expect(response.status).toBe(403)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'indisponivel' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test.each([
    ['da própria loja (same-origin)', { 'Sec-Fetch-Site': 'same-origin' }],
    ['digitado ou de aplicativo (none)', { 'Sec-Fetch-Site': 'none' }],
  ])('pedido %s → cota', async (_, headers) => {
    const response = await post({ cep: CEP, itens: sellable() }, headers)
    expect(response.status).toBe(200)
  })

  test('pedido de outro site não gasta o limite por IP de quem está na página', async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    const drizzle = (payload.db as unknown as PostgresAdapter).drizzle
    const spent = async () =>
      (await drizzle.execute(sql`select key from rate_limits where key like 'shipping:%'`)).rows
        .length
    const from = (site: string) =>
      post(
        { cep: CEP, itens: sellable() },
        { 'x-forwarded-for': '192.0.2.77', 'Sec-Fetch-Site': site },
      )
    try {
      expect((await from('cross-site')).status).toBe(403)
      expect(await spent()).toBe(0)
      // O controle: o pedido da própria loja conta.
      expect((await from('same-origin')).status).toBe(200)
      expect(await spent()).toBe(1)
    } finally {
      resetRateLimiters()
      await drizzle.execute(sql`delete from rate_limits where key like 'shipping:%'`)
    }
  })

  test('Payload que não abre (banco fora na subida) → 503 indisponivel, sem cache', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    opening.fails = true
    try {
      const response = await post({ cep: CEP, itens: sellable() })
      expect(response.status).toBe(503)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(await response.json()).toEqual({ erro: 'indisponivel' })
    } finally {
      opening.fails = false
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(JSON.stringify(logged.mock.calls)).not.toContain(CEP)
  })

  test('pedido da origem da loja, sem Sec-Fetch-Site (navegador antigo) → cota', async () => {
    const response = await post(
      { cep: CEP, itens: sellable() },
      { Origin: payload.config.serverURL },
    )
    expect(response.status).toBe(200)
  })

  test('200: local, dias para postar e opções por preço, sem cache', async () => {
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const body = await response.json()
    expect(body).toEqual({
      local: { cidade: 'São Paulo', uf: 'SP' },
      diasPostagem: 1,
      opcoes: [
        expect.objectContaining({ servico: 'sedex', precoCentavos: 994, prazoMin: 2, prazoMax: 3 }),
        expect.objectContaining({ servico: 'pac', precoCentavos: 1827, prazoMin: 6, prazoMax: 8 }),
      ],
    })
    for (const option of body.opcoes) expect(option.chegaAte).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // O "hoje" da rota é o relógio de verdade: uma data fixa no lugar dele daria um "chega até"
  // que não é nenhum dos dois (o de antes e o de depois da resposta só diferem na virada do dia).
  test('o "chega até" é contado de hoje, no dia de São Paulo', async () => {
    const before = new Date()
    const body = await (await post({ cep: CEP, itens: sellable() })).json()
    const after = new Date()
    expect(body.opcoes).toHaveLength(2)
    for (const { prazoMax, chegaAte } of body.opcoes as { prazoMax: number; chegaAte: string }[]) {
      expect([
        saoPauloDayKey(addBusinessDays(before, prazoMax)),
        saoPauloDayKey(addBusinessDays(after, prazoMax)),
      ]).toContain(chegaAte)
    }
  })

  test('preço e peso vêm do banco, não do pedido (campos extras ignorados)', async () => {
    const response = await post({
      cep: CEP,
      itens: [{ produto: published, quantidade: 2, precoCentavos: 1, peso: 1, altura: 1 }],
      precoCentavos: 1,
    })
    expect(response.status).toBe(200)
    expect(melhorEnvioBody().products).toEqual([
      expect.objectContaining({ weight: 0.35, height: 15, insurance_value: 29.9, quantity: 2 }),
    ])
  })

  test.each([['09010-000'], [' 09010000 ']])(
    'CEP "%s" aceito (só os 8 números seguem)',
    async (cep) => {
      const response = await post({ cep, itens: sellable() })
      expect(response.status).toBe(200)
      expect(melhorEnvioBody().to).toEqual({ postal_code: '09010000' })
      const viaCepCall = fetchSpy.mock.calls.find(([url]) => String(url).startsWith(VIACEP))
      expect(String(viaCepCall?.[0])).toBe(`${VIACEP}/ws/09010000/json/`)
    },
  )

  test.each([
    ['7 dígitos', '0131093'],
    ['9 dígitos', '013109300'],
    ['com letra', '0131093a'],
    ['hífen fora do lugar', '0131-0930'],
    ['vazio', ''],
    ['número', 1310930],
    ['ausente', undefined],
  ])('CEP %s → 400 cep, sem chamar nenhum cliente', async (_, cep) => {
    const response = await post({ cep, itens: sellable() })
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'cep' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('CEP e itens inválidos juntos: o erro é o do CEP', async () => {
    const response = await post({ cep: '123', itens: [] })
    expect(await response.json()).toEqual({ erro: 'cep' })
  })

  // Cada pedido traz o produto à venda: sem a validação, ele seria cotado (200).
  test.each<[string, () => unknown]>([
    ['corpo que não é JSON', () => 'cep=01310930'],
    ['corpo JSON que não é objeto', () => '[1]'],
    ['sem itens', () => ({ cep: CEP })],
    ['lista vazia', () => ({ cep: CEP, itens: [] })],
    [
      `mais de ${MAX_STOCK_IDS} itens`,
      () => ({
        cep: CEP,
        itens: [
          ...sellable(),
          ...Array.from({ length: MAX_STOCK_IDS }, () => ({ produto: draft, quantidade: 1 })),
        ],
      }),
    ],
    ['quantidade 0', () => ({ cep: CEP, itens: [{ produto: published, quantidade: 0 }] })],
    [
      'quantidade fracionada',
      () => ({ cep: CEP, itens: [{ produto: published, quantidade: 1.5 }] }),
    ],
    [
      'produto em texto',
      () => ({ cep: CEP, itens: [{ produto: String(published), quantidade: 1 }] }),
    ],
    [
      'produto acima do maior id do banco',
      () => ({ cep: CEP, itens: [...sellable(), { produto: 2_147_483_648, quantidade: 1 }] }),
    ],
    [
      'variação 0',
      () => ({ cep: CEP, itens: [{ produto: published, variacao: 0, quantidade: 1 }] }),
    ],
  ])('%s → 400 itens', async (_, body) => {
    const response = await post(body())
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'itens' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test(`${MAX_STOCK_IDS} itens ainda cotam`, async () => {
    const itens = [
      ...sellable(),
      ...Array.from({ length: MAX_STOCK_IDS - 1 }, () => ({ produto: draft, quantidade: 1 })),
    ]
    expect((await post({ cep: CEP, itens })).status).toBe(200)
  })

  // Cada corpo traz um pedido válido: sem o teto, ele seria cotado (200).
  test.each<[string, () => [string, Record<string, string>]]>([
    [
      'Content-Length acima do teto',
      () => [
        JSON.stringify({ cep: CEP, itens: sellable() }),
        { 'Content-Length': `${MAX_BODY + 1}` },
      ],
    ],
    ['corpo acima do teto sem Content-Length', () => [paddedBody(MAX_BODY + 1), {}]],
    [
      'corpo acima do teto com Content-Length que mente',
      () => [paddedBody(MAX_BODY + 1), { 'Content-Length': '100' }],
    ],
  ])('%s (16 KB) → 400 itens, sem chamar nenhum cliente', async (_, request) => {
    const response = await post(...request())
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'itens' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('corpo de exatamente 16 KB ainda cota', async () => {
    const body = paddedBody(MAX_BODY)
    expect(Buffer.byteLength(body)).toBe(MAX_BODY)
    expect((await post(body, { 'Content-Length': `${MAX_BODY}` })).status).toBe(200)
  })

  test('sem item vendável (rascunho) → 400 itens', async () => {
    const response = await post({ cep: CEP, itens: [{ produto: draft, quantidade: 1 }] })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ erro: 'itens' })
  })

  test('CEP que o ViaCEP não acha, mas o Melhor Envio entrega → 200 com local null', async () => {
    viaCep = () => json({ erro: 'true' })
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.local).toBeNull()
    expect(body.opcoes).toHaveLength(2)
  })

  test('CEP que o ViaCEP não acha e nenhum serviço atende → 404 naoEncontrado', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    viaCep = () => json({ erro: 'true' })
    melhorEnvio = () =>
      json([
        { ...service(1), error: 'x' },
        { ...service(2), error: 'x' },
      ])
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'naoEncontrado' })
  })

  // Decisão do dono (03/12/2026): sem a resposta do Melhor Envio, "tente de novo", não "confira".
  test('CEP que o ViaCEP não acha e o Melhor Envio fora → 503 indisponivel (não 404)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    viaCep = () => json({ erro: 'true' })
    melhorEnvio = () => json({ message: 'x' }, 500)
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ erro: 'indisponivel' })
  })

  test('Melhor Envio recusa a chave → 503 indisponivel, sem o CEP no log', async () => {
    melhorEnvio = () => json({ message: 'Unauthenticated.' }, 401)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(503)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'indisponivel' })
    expect(JSON.stringify(spy.mock.calls)).not.toContain(CEP)
  })

  test('variável do Melhor Envio faltando → 503 indisponivel, sem chamar ninguém', async () => {
    vi.stubEnv('MELHOR_ENVIO_TOKEN', '')
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(503)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ erro: 'indisponivel' })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(JSON.stringify(spy.mock.calls)).not.toContain(CEP)
  })

  test('nenhum serviço atende: 200 com opcoes vazia, sem o CEP no log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    melhorEnvio = () =>
      json([
        { ...service(1), error: 'x' },
        { ...service(2), error: 'x' },
      ])
    const response = await post({ cep: CEP, itens: sellable() })
    expect(response.status).toBe(200)
    expect((await response.json()).opcoes).toEqual([])
    expect(JSON.stringify(spy.mock.calls)).not.toContain(CEP)
  })
})
