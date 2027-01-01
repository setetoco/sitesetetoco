// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { NextRequest } from 'next/server'
import { REST_POST } from '@payloadcms/next/routes'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import * as suggestions from '@/app/(app)/busca/sugestoes/route'
import * as stock from '@/app/(app)/carrinho/estoque/route'
import * as shipping from '@/app/(app)/carrinho/frete/route'
import * as previous from '@/app/(app)/checkout/anterior/route'
import * as status from '@/app/(app)/checkout/estado/route'
import * as pixOpen from '@/app/(app)/checkout/pix-aberto/route'
import * as attempt from '@/app/(app)/checkout/tentativa/route'
import * as cartJoin from '@/app/(app)/conta/carrinho/route'
import * as accountCode from '@/app/(app)/conta/codigo/route'
import * as withdrawal from '@/app/(app)/conta/desistencia/route'
import * as emailCode from '@/app/(app)/conta/email/codigo/route'
import * as emailChange from '@/app/(app)/conta/email/route'
import * as accountResend from '@/app/(app)/conta/reenviar/route'
import { withApiGuard } from '@/lib/http/apiGuard'
import { LIMITS, type LimitName, resetRateLimiters, TOO_MANY_REQUESTS } from '@/lib/rateLimit'
import config from '@/payload.config'

/**
 * Cada rota de fora tem o seu limite por IP: o pedido inválido também conta (é o robô que manda
 * lixo). Nas rotas que só a cliente logada ou quem passou no anti-robô usa, o pedido daqui (sem
 * conta, sem anti-robô) conta no contador de fora do limite (P-2078,
 * tests/int/limits-after-login.int.spec.ts). Passou do limite → 429 com a frase.
 */
let payload: Payload
let n = 0
const freshIp = () => `192.0.2.${++n}`

beforeAll(async () => {
  vi.stubEnv('RATE_LIMITS_OFF', '0')
  payload = await getPayload({ config })
})
afterEach(async () => {
  resetRateLimiters()
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
})
afterAll(() => {
  vi.unstubAllEnvs()
})

type Send = (ip: string) => Promise<Response>
const json = (url: string, ip: string, body: unknown, method = 'POST') =>
  new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
const get = (url: string, ip: string) =>
  new NextRequest(new URL(url), { headers: { 'x-forwarded-for': ip } })
const guardedPost = withApiGuard(REST_POST(config))
const api = (path: string, ip: string, body: unknown) =>
  handleEndpoints({ config, request: json(`http://localhost:3000/api${path}`, ip, body) })

const routes: [string, LimitName, Send][] = [
  [
    'GET /busca/sugestoes',
    'search',
    (ip) => suggestions.GET(get('http://localhost/busca/sugestoes?q=', ip)),
  ],
  [
    'GET /carrinho/estoque',
    'stock',
    (ip) => stock.GET(get('http://localhost/carrinho/estoque?p=x', ip)),
  ],
  [
    'POST /carrinho/frete',
    'shipping',
    (ip) => shipping.POST(json('http://localhost/carrinho/frete', ip, {})),
  ],
  [
    'GET /checkout/estado',
    'checkoutStatus',
    (ip) => status.GET(get('http://localhost/checkout/estado?ref=x', ip)),
  ],
  [
    'POST /checkout/tentativa',
    'checkoutAttempt',
    (ip) => attempt.POST(json('http://localhost/checkout/tentativa', ip, {})),
  ],
  // O pagamento anterior (P-1112): a tela o consulta a cada 5 s depois do 503 dele.
  [
    'POST /checkout/anterior',
    'checkoutPrevious',
    (ip) => previous.POST(json('http://localhost/checkout/anterior', ip, {})),
  ],
  [
    'POST /checkout/pix-aberto',
    'pixOpen',
    (ip) => pixOpen.POST(json('http://localhost/checkout/pix-aberto', ip, {})),
  ],
  ['POST /api/form-submissions', 'contact', (ip) => api('/form-submissions', ip, { form: 0 })],
  // O carrinho conta na porta da `/api` (src/lib/http/apiGuard.ts), como a rota do Next.
  [
    'POST /api/carts',
    'cart',
    (ip) =>
      guardedPost(json('http://localhost:3000/api/carts', ip, { currency: 'XXX' }), {
        params: Promise.resolve({ slug: ['carts'] }),
      }),
  ],
  // A junção do login tem o limite dela: as edições de carrinho de outras pessoas no mesmo IP
  // (NAT da operadora) não a barram. Daqui, sem conta: o contador de fora
  // (tests/int/limits-after-login.int.spec.ts prova os 2).
  [
    'POST /conta/carrinho',
    'cartJoin',
    (ip) => cartJoin.POST(json('http://localhost/conta/carrinho', ip, {})),
  ],
  // A desistência da compra: cada uma grava e manda 2 e-mails. Sem conta, também o de fora.
  [
    'POST /conta/desistencia',
    'withdrawal',
    (ip) => withdrawal.POST(json('http://localhost/conta/desistencia', ip, {})),
  ],
  // O código do cadastro, o reenvio dele, a troca de e-mail e o código da troca.
  [
    'POST /conta/codigo',
    'accountCode',
    (ip) => accountCode.POST(json('http://localhost/conta/codigo', ip, {})),
  ],
  // Sem o anti-robô, no contador de fora (P-2078): o corpo fora do formato volta antes, com 400.
  [
    'POST /conta/reenviar',
    'accountResend',
    (ip) =>
      accountResend.POST(
        json('http://localhost/conta/reenviar', ip, {
          name: 'Ana Souza',
          email: 'robo@exemplo.com.br',
          password: 'senha-da-cliente-123',
        }),
      ),
  ],
  [
    'POST /conta/email',
    'emailChange',
    (ip) => emailChange.POST(json('http://localhost/conta/email', ip, {})),
  ],
  [
    'POST /conta/email/codigo',
    'accountCode',
    (ip) => emailCode.POST(json('http://localhost/conta/email/codigo', ip, {})),
  ],
]

// O teste das rotas abaixo conta pelo número do próprio código: ele prova que o limite barra, não
// quanto. O número da cotação fica escrito aqui: mudá-lo tem de ser de propósito.
test('a cotação do frete vale 30 pedidos por minuto, por IP', () => {
  expect(LIMITS.shipping).toEqual({ points: 30, duration: 60 })
})

describe('limite por IP em cada rota de fora', () => {
  test.each(routes)(
    '%s: passou do limite → 429 com a frase',
    async (_, name, send) => {
      const ip = freshIp()
      for (let i = 0; i < LIMITS[name].points; i++) {
        expect((await send(ip)).status).not.toBe(429)
      }
      const blocked = await send(ip)
      expect(blocked.status).toBe(429)
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
      const body = await blocked.json()
      expect(body.error ?? body.errors?.[0]?.message).toBe(TOO_MANY_REQUESTS)
      // Outro IP segue livre.
      expect((await send(freshIp())).status).not.toBe(429)
    },
    60_000,
  )
})
