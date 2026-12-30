// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { REST_POST } from '@payloadcms/next/routes'
import { APIError, createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { withApiGuard } from '@/lib/http/apiGuard'
import {
  consumeLimit,
  limitPayloadRequest,
  NO_CLIENT_IP,
  NO_IP_RETRY_SECONDS,
  resetRateLimiters,
  storedKey,
} from '@/lib/rateLimit'
import { limitRoute } from '@/lib/rateLimit/route'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { fakeMedia } from '../helpers/media'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'
import { shippingData } from '../helpers/shippingData'

/**
 * P-1136 (decisão 3 da parte 6): na loja no ar, o pedido que chega sem o IP do cliente (a
 * hospedagem não pôs o cabeçalho de `TRUSTED_IP_HEADER`) é recusado com 503 sem cache, em vez de
 * cair na chave única `sem-ip`, que faria a loja inteira dividir cada limite. O erro vai ao log e
 * o aviso ao dono sai no máximo 1 vez por hora para todos os servidores. Fora da loja no ar
 * (dev, testes, perf), como antes.
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const TRUSTED = 'cf-connecting-ip'
let productId = 0

const db = () => (payload.db as unknown as PostgresAdapter).drizzle
const limitKeys = async () =>
  ((await db().execute(sql`select key from rate_limits`)).rows as { key: string }[])
    .map((row) => row.key)
    .sort()
const live = () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('TRUSTED_IP_HEADER', TRUSTED)
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://www.setetoco.com.br')
}
const noIp = () => new Headers({ 'x-forwarded-for': '203.0.113.5' })
const withIp = (ip = '203.0.113.9') => new Headers({ [TRUSTED]: ip })

beforeAll(async () => {
  payload = await getPayload({ config })
  const image = await fakeMedia(payload, 'Foto do pedido sem IP')
  productId = (
    await payload.create({
      collection: 'products',
      data: {
        title: `Vela sem IP ${stamp}`,
        slug: `vela-sem-ip-${stamp}`,
        gallery: [{ image }],
        priceInBRLEnabled: true,
        priceInBRL: 900,
        inventory: 20,
        _status: 'published',
        ...shippingData(),
      },
      context: { disableRevalidate: true },
    })
  ).id
})
beforeEach(async () => {
  resetRateLimiters()
  await db().execute(sql`delete from rate_limits`)
  await clearPaymentJobs(payload)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
afterAll(async () => {
  resetRateLimiters()
  await db().execute(sql`delete from rate_limits`)
  await clearPaymentJobs(payload)
  await deleteDocsCreatedSince(startedAt)
})

describe('loja no ar', () => {
  test('sem IP: recusa sem contar; 1 erro no log e 1 aviso ao dono, por mais pedidos que venham', async () => {
    live()
    const error = vi.spyOn(payload.logger, 'error')
    for (const name of ['api', 'login', 'paymentPix', 'cart'] as const) {
      expect(await consumeLimit(payload, name, noIp())).toEqual({
        ok: false,
        retryAfter: NO_IP_RETRY_SECONDS,
        noIp: true,
      })
    }
    // Nenhum limite contou (nem a chave única `sem-ip`); só a marca do aviso da hora.
    expect(await limitKeys()).toEqual([storedKey(payload, 'ownerAlarm', 'sem-ip')])
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'sem-ip' }])
    const logged = error.mock.calls.filter(([o]) =>
      /sem o IP do cliente/.test(String((o as { msg?: string }).msg)),
    )
    expect(logged).toHaveLength(1)
    // Outro servidor (os contadores em memória do zero) também não avisa de novo: a marca é do banco.
    resetRateLimiters()
    expect((await consumeLimit(payload, 'api', noIp())).ok).toBe(false)
    expect(await queuedOwnerAlerts(payload)).toHaveLength(1)
  })

  test('com o IP do cabeçalho confiável: conta por IP, como sempre', async () => {
    live()
    expect(await consumeLimit(payload, 'api', withIp())).toEqual({ ok: true })
    expect(await limitKeys()).toEqual([storedKey(payload, 'api', '203.0.113.9')])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('rota da loja: 503 sem cache, no formato `{ error }`, com Retry-After', async () => {
    live()
    const res = (await limitRoute('search', new Request('http://x/busca', { headers: noIp() })))!
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('retry-after')).toBe(String(NO_IP_RETRY_SECONDS))
    expect(await res.json()).toEqual({ error: NO_CLIENT_IP })
  })

  test('dentro do Payload (login, esqueci a senha): erro 503 público, sem cache', async () => {
    live()
    const req = await createLocalReq({}, payload)
    Object.assign(req, { payloadAPI: 'REST', headers: noIp() })
    const thrown = await limitPayloadRequest(req, 'login').catch((e: unknown) => e)
    expect(thrown).toBeInstanceOf(APIError)
    expect(thrown).toMatchObject({ status: 503, message: NO_CLIENT_IP, isPublic: true })
    expect(req.responseHeaders?.get('cache-control')).toBe('no-store')
  })

  test('/api: 503 sem cache no formato do Payload; a foto lida pelo otimizador (sem cabeçalho) segue', async () => {
    live()
    const inner = vi.fn(async () => Response.json({ ok: true }))
    const guarded = withApiGuard(inner)
    const args = { params: Promise.resolve({ slug: ['products'] }) }
    const res = await guarded(new Request('http://x/api/products', { headers: noIp() }), args)
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ errors: [{ message: NO_CLIENT_IP }] })
    expect(inner).not.toHaveBeenCalled()
    const photo = await guarded(new Request('http://x/api/media/file/foto.webp'), {
      params: Promise.resolve({ slug: ['media', 'file', 'foto.webp'] }),
    })
    expect(photo.status).toBe(200)
    // A foto com o IP de alguém conta como qualquer leitura.
    await guarded(new Request('http://x/api/media/file/foto.webp', { headers: withIp() }), args)
    expect(await limitKeys()).toEqual(
      [
        storedKey(payload, 'apiRead', '203.0.113.9'),
        storedKey(payload, 'ownerAlarm', 'sem-ip'),
      ].sort(),
    )
  })

  test('carrinho de convidado: a edição pelo plugin, com o segredo no corpo, não é recusada', async () => {
    live()
    const POST = withApiGuard(REST_POST(config))
    const call = async (path: string, body: unknown) =>
      POST(
        new Request(`http://localhost:3000${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [TRUSTED]: '203.0.113.20' },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ slug: path.split('/').slice(2) }) },
      )
    const created = await call('/api/carts', {
      items: [{ product: productId, quantity: 1 }],
      currency: 'BRL',
    })
    expect(created.status).toBe(201)
    const { doc } = await created.json()
    const added = await call(`/api/carts/${doc.id}/add-item`, {
      item: { product: productId },
      quantity: 1,
      secret: doc.secret,
    })
    expect(added.status).toBe(200)
    expect(await limitKeys()).toEqual([storedKey(payload, 'cart', '203.0.113.20')])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})

describe('fora da loja no ar (dev, testes, perf local)', () => {
  test('sem IP: a chave única de antes, sem recusa nem aviso', async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    vi.stubEnv('TRUSTED_IP_HEADER', '')
    expect(await consumeLimit(payload, 'api', new Headers())).toEqual({ ok: true })
    expect(await limitKeys()).toEqual([storedKey(payload, 'api', 'sem-ip')])
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('o perf local (produção com o sinal de teste e endereço localhost) também', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('LOCAL_PRODUCTION_TEST', '1')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'http://localhost:3999')
    vi.stubEnv('TRUSTED_IP_HEADER', '')
    expect(await consumeLimit(payload, 'api', new Headers())).toEqual({ ok: true })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})
