// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { NextRequest } from 'next/server'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import * as previous from '@/app/(app)/checkout/anterior/route'
import * as status from '@/app/(app)/checkout/estado/route'
import * as pixOpen from '@/app/(app)/checkout/pix-aberto/route'
import * as attempt from '@/app/(app)/checkout/tentativa/route'
import * as cartJoinRoute from '@/app/(app)/conta/carrinho/route'
import * as withdrawalRoute from '@/app/(app)/conta/desistencia/route'
import * as signupRoute from '@/app/(app)/conta/cadastro/route'
import * as codeRoute from '@/app/(app)/conta/codigo/route'
import * as emailRoute from '@/app/(app)/conta/email/route'
import * as emailCodeRoute from '@/app/(app)/conta/email/codigo/route'
import * as resendRoute from '@/app/(app)/conta/reenviar/route'
import {
  consumeAccountLimit,
  consumeKeyLimit,
  consumeLimit,
  LIMITS,
  type LimitName,
  OUTSIDE,
  resetRateLimiters,
  TOO_MANY_REQUESTS,
} from '@/lib/rateLimit'
import type { User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { HUMAN_TOKEN, siteverified } from '../helpers/fakeSiteverify'
import { sessionToken } from '../helpers/session'

// O `after` do Next: fora de um pedido ele lança, e o trabalho roda antes da resposta.
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {
    throw new Error('fora de um pedido')
  },
}))
// O tempo mínimo da recusa do código: sem a espera de verdade (tests/int/steady-time.int.spec.ts).
vi.mock('@/lib/auth/steadyTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/steadyTime')>()),
  settleAt: async () => undefined,
}))

/**
 * P-2078 (D-0098): o limite da cliente conta só depois do login ou do anti-robô. O pedido sem
 * conta, de outro site ou sem passar no anti-robô gasta o contador de fora (`OUTSIDE`), com os
 * mesmos números, e nunca a vez da cliente no mesmo IP. Cada teste enche um contador até o fim
 * (sem mandar centenas de pedidos) e confere quem ainda passa.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let token: string
let userID: number
let n = 0
const freshIp = () => `203.0.113.${++n}`
const freshEmail = () => `limite-${startedAt.getTime()}-${++n}@exemplo.com.br`
const fromIp = (ip: string) => new Headers({ 'x-forwarded-for': ip })

beforeAll(async () => {
  vi.stubEnv('RATE_LIMITS_OFF', '0')
  payload = await getPayload({ config })
  // Num banco sem contas, a 1ª viraria admin.
  await payload.create({
    collection: 'users',
    data: { email: freshEmail(), password: PASSWORD, roles: ['admin'] },
  })
  const email = freshEmail()
  const user = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles: ['customer'] },
    context: { publicSignup: true },
  })
  userID = user.id
  token = await sessionToken(payload, { email, password: PASSWORD })
})
afterEach(async () => {
  vi.restoreAllMocks()
  resetRateLimiters()
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(sql`delete from rate_limits`)
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await deleteDocsCreatedSince(startedAt)
})

/** Gasta `name` até o fim, ou até sobrar `left`, para esta chave (o IP, mais o `extra`). */
async function spend(name: LimitName, ip: string, extra?: string, left = 0) {
  for (let i = 0; i < LIMITS[name].points - left; i++) {
    await consumeLimit(payload, name, fromIp(ip), extra)
  }
}
/** Gasta `name` até sobrar 1 vez da cliente: o pedido seguinte dela passa só se nada mais gastou. */
const almostFull = (name: LimitName, ip: string) => spend(name, ip, undefined, 1)

type Who = 'cliente' | 'sem conta' | 'outro site'
const headersOf = (ip: string, who: Who): Record<string, string> => ({
  'Content-Type': 'application/json',
  'x-forwarded-for': ip,
  ...(who === 'sem conta' ? {} : { Authorization: `JWT ${token}` }),
  ...(who === 'outro site'
    ? { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://outro-site.example' }
    : { 'Sec-Fetch-Site': 'same-origin' }),
})
const post = (path: string, ip: string, who: Who, body: unknown = {}) =>
  new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: headersOf(ip, who),
    body: JSON.stringify(body),
  })

type CheckoutRoute = {
  path: string
  ip: LimitName
  account?: LimitName
  foreignSite: boolean
  send: (ip: string, who: Who) => Promise<Response>
}
const checkoutRoutes: CheckoutRoute[] = [
  {
    path: 'POST /checkout/pix-aberto',
    ip: 'pixOpen',
    account: 'pixOpenAccount',
    foreignSite: true,
    send: (ip, who) => pixOpen.POST(post('/checkout/pix-aberto', ip, who)),
  },
  {
    path: 'POST /checkout/anterior',
    ip: 'checkoutPrevious',
    account: 'checkoutPreviousAccount',
    foreignSite: true,
    send: (ip, who) => previous.POST(post('/checkout/anterior', ip, who)),
  },
  {
    path: 'GET /checkout/estado',
    ip: 'checkoutStatus',
    account: 'checkoutStatusAccount',
    // GET: o cookie Lax vai na navegação de topo vinda de outro site.
    foreignSite: true,
    send: (ip, who) =>
      status.GET(
        new NextRequest(new URL('http://localhost:3000/checkout/estado?ref=x'), {
          headers: headersOf(ip, who),
        }),
      ),
  },
  {
    path: 'POST /checkout/tentativa',
    ip: 'checkoutAttempt',
    foreignSite: false,
    send: (ip, who) => attempt.POST(post('/checkout/tentativa', ip, who)),
  },
]

test('os números da P-2078 (D-0098): mudar um deles tem de ser de propósito', () => {
  const minutes = (name: LimitName) => [LIMITS[name].points, LIMITS[name].duration / 60]
  expect(minutes('paymentPix')).toEqual([60, 10])
  expect(minutes('paymentCard')).toEqual([20, 10])
  expect(minutes('paymentAccount')).toEqual([10, 10])
  expect(minutes('pixOpen')).toEqual([120, 10])
  expect(minutes('pixOpenAccount')).toEqual([20, 10])
  expect(minutes('checkoutStatus')).toEqual([600, 1])
  expect(minutes('checkoutPrevious')).toEqual([600, 1])
  expect(minutes('checkoutAttempt')).toEqual([600, 1])
  expect(minutes('signup')).toEqual([60, 60])
  expect(minutes('signupDay')).toEqual([120, 24 * 60])
  expect(minutes('accountCode')).toEqual([20, 15])
  expect(minutes('forgotPassword')).toEqual([20, 60])
  expect(minutes('accountResend')).toEqual([30, 60])
  expect(minutes('emailChange')).toEqual([20, 60])
  expect(minutes('emailChangeAccount')).toEqual([5, 60])
  expect(minutes('emailChangeTarget')).toEqual([5, 24 * 60])
  // O código da troca de e-mail: os números do código do cadastro, num contador próprio.
  expect(minutes('emailChangeCode')).toEqual([20, 15])
})

describe.each(checkoutRoutes)('$path', (route) => {
  test('sem conta: só o contador de fora; cheio, 429, e a cliente logada no mesmo IP segue', async () => {
    const ip = freshIp()
    expect((await route.send(ip, 'sem conta')).status).toBe(401)
    await spend(route.ip, ip, OUTSIDE)
    const blocked = await route.send(ip, 'sem conta')
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toEqual({ error: TOO_MANY_REQUESTS })
    expect((await route.send(ip, 'cliente')).status).not.toBe(429)
  })

  test('os pedidos sem conta (e os de outro site) nunca gastam a vez da cliente', async () => {
    const ip = freshIp()
    await almostFull(route.ip, ip)
    for (let i = 0; i < 3; i++) expect((await route.send(ip, 'sem conta')).status).toBe(401)
    if (route.foreignSite) {
      for (let i = 0; i < 3; i++) expect((await route.send(ip, 'outro site')).status).toBe(403)
    }
    expect((await route.send(ip, 'cliente')).status).not.toBe(429)
  })

  test('a cliente logada gasta o contador dela; cheio, 429 só para ela, e o pedido sem conta segue no dele', async () => {
    const ip = freshIp()
    await spend(route.ip, ip)
    expect((await route.send(ip, 'cliente')).status).toBe(429)
    expect((await route.send(ip, 'sem conta')).status).toBe(401)
  })

  if (route.foreignSite) {
    test('de outro site, mesmo com o login: só o contador de fora (403)', async () => {
      const ip = freshIp()
      await spend(route.ip, ip)
      expect((await route.send(ip, 'outro site')).status).toBe(403)
      await spend(route.ip, ip, OUTSIDE)
      expect((await route.send(ip, 'outro site')).status).toBe(429)
    })
  }

  const account = route.account
  if (account && route.foreignSite) {
    test('de outro site, mesmo com o login: a vez da conta fica intocada', async () => {
      for (let i = 0; i < LIMITS[account].points - 1; i++) {
        await consumeAccountLimit(payload, account, userID)
      }
      for (let i = 0; i < 3; i++)
        expect((await route.send(freshIp(), 'outro site')).status).toBe(403)
      expect((await route.send(freshIp(), 'cliente')).status).not.toBe(429)
    })
  }
  if (account) {
    test('também por conta: cheio, 429 em qualquer IP', async () => {
      for (let i = 0; i < LIMITS[account].points; i++) {
        await consumeAccountLimit(payload, account, userID)
      }
      expect((await route.send(freshIp(), 'cliente')).status).toBe(429)
    })
  }
})

describe('conta: o limite da cliente conta depois do anti-robô', () => {
  const formRoutes = [
    { path: '/conta/cadastro', limit: 'signup', route: signupRoute.POST },
    { path: '/conta/reenviar', limit: 'accountResend', route: resendRoute.POST },
  ] as const
  const body = (turnstileToken?: string) => ({
    name: 'Ana Souza',
    email: freshEmail(),
    password: PASSWORD,
    ...(turnstileToken ? { turnstileToken } : {}),
  })
  const send = (
    route: (r: Request) => Promise<Response>,
    path: string,
    ip: string,
    data: unknown,
  ) => route(post(path, ip, 'sem conta', data))

  test.each(formRoutes)(
    '$path: o robô gasta só o contador de fora; o de quem passou no anti-robô fica livre',
    async ({ path, limit, route }) => {
      vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
      const ip = freshIp()
      // O contador da cliente cheio: o robô continua com o 403 dele, e quem passa recebe 429.
      await spend(limit, ip)
      expect((await send(route, path, ip, body())).status).toBe(403)
      expect((await send(route, path, ip, body(HUMAN_TOKEN))).status).toBe(429)
      // O contador de fora cheio: o robô recebe 429, e quem passa no anti-robô segue.
      const other = freshIp()
      await spend(limit, other, OUTSIDE)
      expect((await send(route, path, other, body())).status).toBe(429)
      expect((await send(route, path, other, body(HUMAN_TOKEN))).status).toBe(200)
    },
  )

  test.each(formRoutes)(
    '$path: os pedidos do robô nunca gastam a vez de quem passa no anti-robô',
    async ({ path, limit, route }) => {
      vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
      const ip = freshIp()
      await almostFull(limit, ip)
      for (let i = 0; i < 3; i++) expect((await send(route, path, ip, body())).status).toBe(403)
      expect((await send(route, path, ip, body(HUMAN_TOKEN))).status).toBe(200)
    },
  )

  // Antes do anti-robô, o limite geral (`api`, o mesmo da `/api`): nenhum pedido chama a
  // Cloudflare sem contar, e o corpo torto também conta.
  test.each(formRoutes)(
    '$path: o limite geral conta antes do anti-robô; cheio, 429 sem chamar a Cloudflare',
    async ({ path, route }) => {
      const ip = freshIp()
      await almostFull('api', ip)
      expect((await send(route, path, ip, {})).status).toBe(400)
      const calls = siteverified.length
      const res = await send(route, path, ip, body(HUMAN_TOKEN))
      expect(res.status).toBe(429)
      expect(await res.json()).toEqual({ error: TOO_MANY_REQUESTS })
      expect(siteverified.length).toBe(calls)
    },
  )

  test('cadastro: também 120 por dia por IP', async () => {
    const ip = freshIp()
    await spend('signupDay', ip)
    const res = await send(signupRoute.POST, '/conta/cadastro', ip, body(HUMAN_TOKEN))
    expect(res.status).toBe(429)
  })

  test('"Esqueci a senha": o robô gasta só o contador de fora', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const forgot = (ip: string, turnstileToken?: string) =>
      handleEndpoints({
        config,
        request: new Request('http://localhost:3000/api/users/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
          body: JSON.stringify({ email: freshEmail(), turnstileToken }),
        }),
      })
    // Os pedidos do robô nunca gastam a vez de quem passa.
    const first = freshIp()
    await almostFull('forgotPassword', first)
    for (let i = 0; i < 3; i++) expect((await forgot(first)).status).toBe(403)
    expect((await forgot(first, HUMAN_TOKEN)).status).toBe(200)
    const ip = freshIp()
    await spend('forgotPassword', ip)
    expect((await forgot(ip)).status).toBe(403)
    expect((await forgot(ip, HUMAN_TOKEN)).status).toBe(429)
    const other = freshIp()
    await spend('forgotPassword', other, OUTSIDE)
    expect((await forgot(other)).status).toBe(429)
    expect((await forgot(other, HUMAN_TOKEN)).status).toBe(200)
  })

  test('código do cadastro: o certo devolve o que gastou', async () => {
    const mails: { text: string }[] = []
    vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
      mails.push(message as { text: string })
    })
    const email = freshEmail()
    const signupIp = freshIp()
    const signed = await send(signupRoute.POST, '/conta/cadastro', signupIp, {
      name: 'Ana Souza',
      email,
      password: PASSWORD,
      turnstileToken: HUMAN_TOKEN,
    })
    expect(signed.status).toBe(200)
    expect(mails).toHaveLength(1)
    const code = mails[0]!.text.match(/^\d{6}$/m)![0]
    const ip = freshIp()
    for (let i = 0; i < LIMITS.accountCode.points - 1; i++) {
      await consumeLimit(payload, 'accountCode', fromIp(ip))
    }
    const confirm = (sent: string) =>
      codeRoute.POST(
        post('/conta/codigo', ip, 'sem conta', { email, code: sent, password: PASSWORD }),
      )
    expect((await confirm(code)).status).toBe(200)
    // O certo não ficou gasto: ainda cabe um pedido antes do limite.
    expect((await confirm('000000')).status).toBe(400)
    expect((await confirm('000000')).status).toBe(429)
  })
})

describe('conta logada: o limite conta depois do login', () => {
  // A3 do item 7: 10 pedidos sem conta no mesmo IP da operadora barravam a desistência da cliente.
  describe.each([
    { path: '/conta/desistencia', limit: 'withdrawal', route: withdrawalRoute.POST, foreign: 403 },
    // A junção do carrinho pede o segredo dele: o pedido de outro site não muda nada sem ele.
    { path: '/conta/carrinho', limit: 'cartJoin', route: cartJoinRoute.POST, foreign: null },
  ] as const)('POST $path', ({ path, limit, route, foreign }) => {
    const send = (ip: string, who: Who) => route(post(path, ip, who))

    test('sem conta: 401 no contador de fora, sem gastar a vez da cliente; cheio, 429 só para ele', async () => {
      const ip = freshIp()
      await almostFull(limit, ip)
      for (let i = 0; i < 3; i++) expect((await send(ip, 'sem conta')).status).toBe(401)
      // A cliente passa da porta: o corpo vazio é dela (400), e a vez dela acaba aí.
      expect((await send(ip, 'cliente')).status).toBe(400)
      expect((await send(ip, 'cliente')).status).toBe(429)
      await spend(limit, ip, OUTSIDE)
      expect((await send(ip, 'sem conta')).status).toBe(429)
    })

    if (foreign) {
      test('de outro site, mesmo com o login: 403 no contador de fora', async () => {
        const ip = freshIp()
        await almostFull(limit, ip)
        for (let i = 0; i < 3; i++) expect((await send(ip, 'outro site')).status).toBe(foreign)
        expect((await send(ip, 'cliente')).status).toBe(400)
      })
    }

    test('sem conta, o corpo nem é lido', async () => {
      const request = post(path, freshIp(), 'sem conta')
      expect((await route(request)).status).toBe(401)
      expect(request.bodyUsed).toBe(false)
    })
  })

  test('troca do e-mail: sem conta, só o contador de fora; o da cliente fica livre', async () => {
    const ip = freshIp()
    await spend('emailChange', ip, OUTSIDE)
    const anon = await emailRoute.POST(
      post('/conta/email', ip, 'sem conta', { email: freshEmail(), password: PASSWORD }),
    )
    expect(anon.status).toBe(429)
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const mine = await emailRoute.POST(
      post('/conta/email', ip, 'cliente', { email: freshEmail(), password: PASSWORD }),
    )
    expect(mine.status).toBe(200)
  })

  test('troca do e-mail: 5 por hora por conta', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    for (let i = 0; i < LIMITS.emailChangeAccount.points; i++) {
      await consumeAccountLimit(payload, 'emailChangeAccount', userID)
    }
    const res = await emailRoute.POST(
      post('/conta/email', freshIp(), 'cliente', { email: freshEmail(), password: PASSWORD }),
    )
    expect(res.status).toBe(429)
  })

  // Conta só o código que sai de fato (escolha do coordenador, 30/12/2026): a resposta é a mesma, e
  // o endereço que já recebeu 5 hoje não recebe o 6º.
  /**
   * Uma conta nova, logada, e o pedido de troca do e-mail dela: a da cliente já pediu trocas neste
   * arquivo, e a cota dela espera 1 minuto entre dois e-mails.
   */
  async function freshAccount() {
    const email = freshEmail()
    const user = await payload.create({
      collection: 'users',
      data: { email, password: PASSWORD, roles: ['customer'] },
      context: { publicSignup: true },
    })
    const token = await sessionToken(payload, { email, password: PASSWORD })
    const ask = (target: string) =>
      emailRoute.POST(
        new Request('http://localhost:3000/conta/email', {
          method: 'POST',
          headers: { ...headersOf(freshIp(), 'cliente'), Authorization: `JWT ${token}` },
          body: JSON.stringify({ email: target, password: PASSWORD }),
        }),
      )
    return { user, ask }
  }

  test('troca do e-mail: 5 códigos por dia para o mesmo endereço, contados só quando saem; passou, nada gravado e a cota da conta volta', async () => {
    const sent: string[] = []
    vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
      sent.push(String((message as { to: string }).to))
    })
    const warn = vi.spyOn(payload.logger, 'warn')
    const { user, ask } = await freshAccount()
    const full = freshEmail()
    for (let i = 0; i < LIMITS.emailChangeTarget.points; i++) {
      await consumeKeyLimit(payload, 'emailChangeTarget', `email:${full}`)
    }
    expect((await ask(full.toUpperCase())).status).toBe(200)
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith({
        msg: 'Conta: o endereço novo já recebeu os códigos do dia; este não saiu',
        userID: user.id,
      }),
    )
    expect(sent).toEqual([])
    // Nada gravado: o código que ela já tivesse seguiria valendo.
    const stored = await payload.db.findOne<User>({
      collection: 'users',
      where: { id: { equals: user.id } },
    })
    expect(stored?.emailChange?.hash ?? null).toBeNull()
    // A cota da conta voltou: outro endereço, logo em seguida, recebe o código.
    const other = freshEmail()
    expect((await ask(other)).status).toBe(200)
    await vi.waitFor(() => expect(sent).toEqual([other]))
  })

  test('troca do e-mail: o código que sai gasta uma vez do endereço novo', async () => {
    const sent: string[] = []
    vi.spyOn(payload, 'sendEmail').mockImplementation(async (message) => {
      sent.push(String((message as { to: string }).to))
    })
    const { ask } = await freshAccount()
    const target = freshEmail()
    const res = await ask(target)
    expect(res.status).toBe(200)
    expect(sent).toEqual([target])
    for (let i = 0; i < LIMITS.emailChangeTarget.points - 1; i++) {
      expect(await consumeKeyLimit(payload, 'emailChangeTarget', `email:${target}`)).toEqual({
        ok: true,
      })
    }
    const over = await consumeKeyLimit(payload, 'emailChangeTarget', `email:${target}`)
    expect(over.ok).toBe(false)
  })

  test('troca do e-mail: o pedido para um endereço com dona (o código não sai) não gasta a vez dele', async () => {
    vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
    const owned = freshEmail()
    await payload.create({
      collection: 'users',
      data: { email: owned, password: PASSWORD, roles: ['customer'] },
      context: { publicSignup: true },
    })
    expect(
      (
        await emailRoute.POST(
          post('/conta/email', freshIp(), 'cliente', { email: owned, password: PASSWORD }),
        )
      ).status,
    ).toBe(200)
    for (let i = 0; i < LIMITS.emailChangeTarget.points; i++) {
      expect(await consumeKeyLimit(payload, 'emailChangeTarget', `email:${owned}`)).toEqual({
        ok: true,
      })
    }
  })

  test('código da troca do e-mail: sem conta, só o contador de fora', async () => {
    const ip = freshIp()
    await spend('emailChangeCode', ip, OUTSIDE)
    const anon = await emailCodeRoute.POST(post('/conta/email/codigo', ip, 'sem conta', {}))
    expect(anon.status).toBe(429)
    const mine = await emailCodeRoute.POST(post('/conta/email/codigo', ip, 'cliente', {}))
    expect(mine.status).toBe(400)
  })

  test('código da troca do e-mail: o código do cadastro (sem conta) no mesmo IP não gasta a vez da cliente logada', async () => {
    const ip = freshIp()
    await spend('accountCode', ip)
    const mine = await emailCodeRoute.POST(post('/conta/email/codigo', ip, 'cliente', {}))
    expect(mine.status).toBe(400)
  })
})
