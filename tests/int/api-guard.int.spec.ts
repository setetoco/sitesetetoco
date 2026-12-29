// @vitest-environment node
import { readFileSync } from 'node:fs'

import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { MAX_API_BODY_BYTES, MAX_UPLOAD_BYTES, withApiGuard } from '@/lib/http/apiGuard'
import { LIMITS, resetRateLimiters, storedKey, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { sessionToken } from '../helpers/session'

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

  // O teto da foto só para o admin de verdade (o token assinado que o Payload confere).
  const startedAt = new Date()
  const stamp = startedAt.getTime()
  // Como o navegador manda (o Payload só aceita o cookie de quem é do próprio site).
  const SAME_SITE = { 'sec-fetch-site': 'same-origin' }
  const ADMIN = { ...SAME_SITE, cookie: '' }
  let customerCookie = ''
  beforeAll(async () => {
    const payload = await getPayload({ config })
    const login = async (role: 'admin' | 'customer') => {
      const email = `${role}-porta-${stamp}@exemplo.com.br`
      const password = 'senha-de-teste-longa'
      await payload.create({
        collection: 'users',
        data: { email, password, roles: [role], _verified: true } as never,
      })
      const token = await sessionToken(payload, { email, password })
      return `outro=1; payload-token=${token}`
    }
    // O admin nasce antes da cliente.
    ADMIN.cookie = await login('admin')
    customerCookie = await login('customer')
  }, 60_000)
  afterAll(() => deleteDocsCreatedSince(startedAt))

  test('upload (multipart) das fotos pelo admin: teto da foto, sem diferença de maiúscula; acima → 413', async () => {
    for (const [type, path] of [
      ['multipart/form-data; boundary=x', '/api/media'],
      ['Multipart/Form-Data; boundary=x', '/api/media/7'],
    ]) {
      const ok = inner()
      const passed = await withApiGuard(ok.handler)(
        request('POST', streamed(MAX_API_BODY_BYTES * 2), { 'content-type': type, ...ADMIN }, path),
        args,
      )
      expect(passed.status).toBe(200)
    }
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request(
        'POST',
        streamed(MAX_UPLOAD_BYTES + 1),
        { 'content-type': 'multipart/form-data; boundary=x', ...ADMIN },
        '/api/media',
      ),
      args,
    )
    expect(res.status).toBe(413)
  })

  // Revisão de segurança da parte 6: só o admin prende 10 MB de memória por pedido.
  test('upload sem ser o admin (sem login, token falso, cliente): o teto geral', async () => {
    const forged = ADMIN.cookie.replace(
      /payload-token=([^.]+\.[^.]+)\.[^;]+/,
      'payload-token=$1.assinatura-falsa',
    )
    expect(forged).not.toBe(ADMIN.cookie)
    for (const cookie of [
      undefined,
      'payload-token=',
      'payload-token=abc.def.ghi',
      'meu-payload-token=abc',
      forged,
      customerCookie,
    ]) {
      const big = inner()
      const res = await withApiGuard(big.handler)(
        request(
          'POST',
          streamed(MAX_API_BODY_BYTES + 1),
          {
            'content-type': 'multipart/form-data; boundary=x',
            ...SAME_SITE,
            ...(cookie ? { cookie } : {}),
          },
          '/api/media',
        ),
        args,
      )
      expect(res.status, cookie).toBe(413)
      expect(big.handler).not.toHaveBeenCalled()
    }
  })

  // Revisão da parte 6: só o `POST` do initiate e do webhook fica sem o limite da porta.
  test.each([
    ['PATCH', '/api/payments/mercadopago/initiate'],
    ['PUT', '/api/payments/mercadopago/initiate'],
    ['DELETE', '/api/payments/mercadopago/webhooks'],
    ['PATCH', '/api/payments/mercadopago/webhooks'],
  ])('%s em %s conta no limite e tem o teto de corpo', async (method, path) => {
    const big = inner()
    const res = await withApiGuard(big.handler)(
      request(method, streamed(MAX_API_BODY_BYTES + 1), {}, path),
      args,
    )
    expect(res.status).toBe(413)
    expect(big.handler).not.toHaveBeenCalled()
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

  test('passou do limite → 429 no formato do Payload, com Retry-After; a leitura tem limite próprio', async () => {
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
    expect(blocked.headers.get('cache-control')).toBe('no-store')
    // A leitura tem limite próprio (`apiRead`): as escritas gastas não a barram.
    expect((await guarded(request('GET', null, ip), args)).status).toBe(200)
    // O aviso do Mercado Pago tem assinatura própria e não divide o limite com o IP de ninguém.
    const webhook = request('POST', '{}', ip, '/api/payments/mercadopago/webhooks')
    expect((await guarded(webhook, args)).status).toBe(200)
  }, 60_000)
})

describe('limite de leitura por IP (P-1137)', () => {
  let payload: Payload
  const rows = async () =>
    (
      await (payload.db as unknown as PostgresAdapter).drizzle.execute(
        sql`select key, points from rate_limits`,
      )
    ).rows as { key: string; points: number }[]
  beforeAll(async () => {
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    payload = await getPayload({ config })
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.stubEnv('RATE_LIMITS_OFF', '0')
    resetRateLimiters()
    await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
  })
  afterAll(() => vi.unstubAllEnvs())

  test('GET, HEAD, OPTIONS e o POST que vira GET gastam o `apiRead`; acima dele, 429 sem cache', async () => {
    const ip = { 'x-forwarded-for': '198.18.2.1' }
    const { handler } = inner()
    const guarded = withApiGuard(handler)
    const override = { ...ip, 'x-payload-http-method-override': 'GET' }
    expect((await guarded(request('HEAD', null, ip), args)).status).toBe(200)
    expect((await guarded(request('OPTIONS', null, ip), args)).status).toBe(200)
    expect((await guarded(request('POST', 'limit=1', override), args)).status).toBe(200)
    expect(await rows()).toEqual([{ key: storedKey(payload, 'apiRead', '198.18.2.1'), points: 3 }])
    for (let i = 3; i < LIMITS.apiRead.points; i++) {
      expect((await guarded(request('GET', null, ip), args)).status).toBe(200)
    }
    const blocked = await guarded(request('GET', null, ip), args)
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('cache-control')).toBe('no-store')
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await blocked.json()).toEqual({ errors: [{ message: TOO_MANY_REQUESTS }] })
    // O POST que vira GET também para, e não passa a gastar o limite das escritas.
    expect((await guarded(request('POST', 'limit=1', override), args)).status).toBe(429)
    // Barrada na memória depois de gasto: os pedidos recusados não vão ao banco.
    expect(await rows()).toEqual([
      { key: storedKey(payload, 'apiRead', '198.18.2.1'), points: LIMITS.apiRead.points },
    ])
    // Outro IP segue lendo; a escrita do mesmo IP também (limite próprio).
    expect((await guarded(request('GET', null), args)).status).toBe(200)
    expect((await guarded(request('POST', '{}', ip), args)).status).toBe(200)
  }, 60_000)

  test('o override com outro valor é escrita (o Payload só troca com `GET`)', async () => {
    const ip = { 'x-forwarded-for': '198.18.2.2' }
    const guarded = withApiGuard(inner().handler)
    await guarded(request('POST', '{}', { ...ip, 'x-http-method-override': 'DELETE' }), args)
    expect(await rows()).toEqual([{ key: storedKey(payload, 'api', '198.18.2.2'), points: 1 }])
  })

  test('o agendador da fila com o CRON_SECRET não gasta; sem ele, ou noutra rota, gasta', async () => {
    vi.stubEnv('CRON_SECRET', 'segredo-do-agendador-de-teste-com-32-letras')
    const ip = { 'x-forwarded-for': '198.18.2.3' }
    const guarded = withApiGuard(inner().handler)
    const bearer = { ...ip, authorization: 'Bearer segredo-do-agendador-de-teste-com-32-letras' }
    for (const path of [
      '/api/payload-jobs/run?queue=pagamentos',
      '/api/payload-jobs/run/',
      '/api/payload-jobs/handle-schedules',
    ]) {
      expect((await guarded(request('GET', null, bearer, path), args)).status).toBe(200)
    }
    expect(await rows()).toEqual([])
    await guarded(
      request('GET', null, { ...ip, authorization: 'Bearer errado' }, '/api/payload-jobs/run'),
      args,
    )
    await guarded(request('GET', null, bearer, '/api/products'), args)
    // O aviso do MP só não conta no POST: o GET nele é leitura como outra.
    await guarded(request('GET', null, ip, '/api/payments/mercadopago/webhooks'), args)
    // Nem o POST com troca para GET (o Payload o lê como leitura, com o corpo na busca).
    const overrideHook = { ...ip, 'x-payload-http-method-override': 'GET' }
    await guarded(request('POST', 'a=1', overrideHook, '/api/payments/mercadopago/webhooks'), args)
    expect(await rows()).toEqual([{ key: storedKey(payload, 'apiRead', '198.18.2.3'), points: 4 }])
  })
})

// O que o navegador guarda, ele devolve depois de a cliente sair da conta.
describe('nada da /api fica guardado no navegador', () => {
  const answer = (response: Response, method = 'GET', path = '/api/users/me') =>
    withApiGuard(async () => response)(request(method, null, {}, path), args)
  const cacheOf = async (...from: Parameters<typeof answer>) =>
    (await answer(...from)).headers.get('cache-control')

  test.each([200, 400, 401, 403, 404, 500])('resposta %i: `no-store`', async (status) => {
    expect(await cacheOf(Response.json({}, { status }))).toBe('no-store')
  })

  test('a que pedia para ser guardada também: `no-store`', async () => {
    const response = Response.json({}, { headers: { 'Cache-Control': 'public, max-age=60' } })
    expect(await cacheOf(response)).toBe('no-store')
  })

  test('a que vem pronta e não aceita mudança (redirecionamento): `no-store`, com o destino', async () => {
    const response = await answer(Response.redirect('http://localhost:3000/x', 302))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://localhost:3000/x')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  test('o corpo, a situação e cada cookie seguem como o Payload mandou', async () => {
    const headers = new Headers([
      ['Set-Cookie', 'a=1'],
      ['Set-Cookie', 'b=2'],
      ['X-Outro', 'sim'],
    ])
    const response = await answer(Response.json({ user: 1 }, { status: 201, headers }))
    expect(response.status).toBe(201)
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(response.headers.get('x-outro')).toBe('sim')
    expect(await response.json()).toEqual({ user: 1 })
  })

  test('o corpo acima do teto (413) e o pagamento: `no-store`', async () => {
    const big = await withApiGuard(inner().handler)(
      request('POST', streamed(MAX_API_BODY_BYTES + 1)),
      args,
    )
    expect(big.status).toBe(413)
    expect(big.headers.get('cache-control')).toBe('no-store')
    const path = '/api/payments/mercadopago/initiate'
    expect(await cacheOf(Response.json({}), 'POST', path)).toBe('no-store')
  })

  test('a foto da loja continua guardada; a que falhou e os dados das fotos, não', async () => {
    const photo = () => new Response('x', { headers: { 'Cache-Control': 'public, max-age=60' } })
    const file = '/api/media/file/vela.webp'
    expect(await cacheOf(photo(), 'GET', file)).toBe('public, max-age=60')
    // A que o navegador já tem e não mudou: um `no-store` aqui o faria esquecê-la.
    expect(await cacheOf(new Response(null, { status: 304 }), 'GET', file)).toBeNull()
    expect(await cacheOf(Response.json({}, { status: 404 }), 'GET', file)).toBe('no-store')
    expect(await cacheOf(photo(), 'GET', '/api/media/7')).toBe('no-store')
  })
})

describe('a rota da /api usa o guarda', () => {
  test('todos os métodos passam pelo withApiGuard', () => {
    const source = readFileSync('src/app/(payload)/api/[...slug]/route.ts', 'utf8')
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']) {
      expect(source).toContain(`export const ${method} = withApiGuard(REST_${method}(config))`)
    }
  })
})
