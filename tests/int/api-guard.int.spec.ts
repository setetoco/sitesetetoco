// @vitest-environment node
import { readFileSync } from 'node:fs'

import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { MAX_API_BODY_BYTES, MAX_UPLOAD_BYTES, withApiGuard } from '@/lib/http/apiGuard'
import { LIMITS, resetRateLimiters, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import config from '@/payload.config'

/**
 * Na frente de toda a `/api` do Payload (src/app/(payload)/api/[...slug]/route.ts): teto de
 * bytes no corpo, antes de o Payload ler (ele lê o corpo inteiro antes da rota, até num `POST`
 * com `X-Payload-HTTP-Method-Override: GET`), e um limite geral por IP nas escritas.
 */
type Handler = Parameters<typeof withApiGuard>[0]
const args = { params: Promise.resolve({ slug: ['x'] }) }
let n = 0
const freshIp = () => `198.18.0.${++n}`

/** Corpo em stream, sem Content-Length, de `bytes` bytes em pedaços de 64 KB. */
const streamed = (bytes: number) => {
  let sent = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes) return controller.close()
      const size = Math.min(65_536, bytes - sent)
      sent += size
      controller.enqueue(new Uint8Array(size).fill(32))
    },
  })
}
const request = (
  method: string,
  body: BodyInit | null,
  headers: Record<string, string> = {},
  path = '/api/x',
) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    body,
    headers: { 'x-forwarded-for': freshIp(), ...headers },
    duplex: 'half',
  } as RequestInit)

const inner = () => {
  const read: number[] = []
  const handler: Handler = vi.fn(async (req: Request) => {
    read.push((await req.arrayBuffer()).byteLength)
    return Response.json({ ok: true })
  })
  return { handler, read }
}

describe('teto de bytes', () => {
  test('JSON: exatamente o teto passa inteiro; 1 byte acima → 413 sem chamar o Payload', async () => {
    const ok = inner()
    expect(
      (await withApiGuard(ok.handler)(request('POST', streamed(MAX_API_BODY_BYTES)), args)).status,
    ).toBe(200)
    expect(ok.read).toEqual([MAX_API_BODY_BYTES])

    const big = inner()
    const res = await withApiGuard(big.handler)(
      request('POST', streamed(MAX_API_BODY_BYTES + 1)),
      args,
    )
    expect(res.status).toBe(413)
    expect(big.handler).not.toHaveBeenCalled()
  })

  test('Content-Length acima do teto → 413 sem ler o corpo', async () => {
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request('PATCH', 'x', { 'content-length': String(MAX_API_BODY_BYTES + 1) }),
      args,
    )
    expect(res.status).toBe(413)
    expect(big.handler).not.toHaveBeenCalled()
  })

  test('upload (multipart) das fotos: teto da foto, sem diferença de maiúscula; acima → 413', async () => {
    for (const [type, path] of [
      ['multipart/form-data; boundary=x', '/api/media'],
      ['Multipart/Form-Data; boundary=x', '/api/media/7'],
    ]) {
      const ok = inner()
      const passed = await withApiGuard(ok.handler)(
        request('POST', streamed(MAX_API_BODY_BYTES * 2), { 'content-type': type }, path),
        args,
      )
      expect(passed.status).toBe(200)
    }
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request(
        'POST',
        streamed(MAX_UPLOAD_BYTES + 1),
        { 'content-type': 'multipart/form-data; boundary=x' },
        '/api/media',
      ),
      args,
    )
    expect(res.status).toBe(413)
  })

  test('multipart fora das fotos não ganha o teto do upload', async () => {
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request(
        'POST',
        streamed(MAX_API_BODY_BYTES + 1),
        { 'content-type': 'multipart/form-data; boundary=x' },
        '/api/carts',
      ),
      args,
    )
    expect(res.status).toBe(413)
    expect(big.handler).not.toHaveBeenCalled()
  })

  test('initiate do pagamento: segue direto, sem ler o corpo (o guarda dele conta o limite antes)', async () => {
    const own = inner()
    const res = await withApiGuard(own.handler)(
      request('POST', streamed(MAX_API_BODY_BYTES + 1), {}, '/api/payments/mercadopago/initiate'),
      args,
    )
    expect(res.status).toBe(200)
    expect(own.read).toEqual([MAX_API_BODY_BYTES + 1])
  })

  test('initiate com override para GET não escapa do teto (o Payload lê o corpo e o guarda dele não roda)', async () => {
    for (const header of ['x-payload-http-method-override', 'x-http-method-override']) {
      const big = inner()
      const res = await withApiGuard(big.handler)(
        request(
          'POST',
          streamed(MAX_API_BODY_BYTES + 1),
          { [header]: 'GET', 'content-type': 'application/json' },
          '/api/payments/mercadopago/initiate',
        ),
        args,
      )
      expect(res.status).toBe(413)
      expect(big.handler).not.toHaveBeenCalled()
    }
  })

  test('o override para GET não escapa do teto', async () => {
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request('POST', streamed(MAX_API_BODY_BYTES + 1), {
        'x-payload-http-method-override': 'GET',
      }),
      args,
    )
    expect(res.status).toBe(413)
  })
})

describe('limite geral por IP nas escritas', () => {
  let payload: Payload
  beforeAll(async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    payload = await getPayload({ config })
  })
  afterEach(async () => {
    resetRateLimiters()
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
  })
  afterAll(() => vi.unstubAllEnvs())

  test('passou do limite → 429 no formato do Payload, com Retry-After; GET não conta', async () => {
    const ip = { 'x-forwarded-for': '198.18.1.1' }
    const { handler } = inner()
    const guarded = withApiGuard(handler)
    for (let i = 0; i < LIMITS.api.points; i++) {
      expect((await guarded(request('POST', '{}', ip), args)).status).toBe(200)
    }
    const blocked = await guarded(request('DELETE', null, ip), args)
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await blocked.json()).toEqual({ errors: [{ message: TOO_MANY_REQUESTS }] })
    expect((await guarded(request('GET', null, ip), args)).status).toBe(200)
    // O aviso do Mercado Pago tem assinatura própria e não divide o limite com o IP de ninguém.
    const webhook = request('POST', '{}', ip, '/api/payments/mercadopago/webhooks')
    expect((await guarded(webhook, args)).status).toBe(200)
  }, 60_000)
})

describe('a rota da /api usa o guarda', () => {
  test('POST, PATCH, PUT e DELETE passam pelo withApiGuard', () => {
    const source = readFileSync('src/app/(payload)/api/[...slug]/route.ts', 'utf8')
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      expect(source).toContain(`export const ${method} = withApiGuard(REST_${method}(config))`)
    }
  })
})
