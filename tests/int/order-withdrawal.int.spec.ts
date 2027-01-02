// @vitest-environment node
import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  handleEndpoints,
  initTransaction,
  type Payload,
} from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { POST as withdrawRoute } from '@/app/(app)/conta/desistencia/route'
import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import { orderSituation } from '@/lib/order/situation'
import { keepServerMarks } from '@/lib/order/keepServerMarks'
import { requestWithdrawal } from '@/lib/order/withdrawal'
import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { PAYMENT_ISSUES } from '@/lib/orderIssue'
import {
  CUSTOMER_WITHDRAWAL_EMAIL,
  sendCustomerWithdrawal,
} from '@/payments/jobs/customerWithdrawal'
import { CUSTOMER_WITHDRAWAL_TASK, OWNER_ALERT_TASK } from '@/payments/jobs/names'
import { OWNER_ALERTS } from '@/payments/jobs/ownerAlert'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { storedCheckoutData } from '../helpers/checkoutData'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { cookieToken } from '../helpers/session'

/**
 * Desistir da compra pela loja (P-1185, parte 5 do checkout, passo 9; Decreto 7.962, art. 5º):
 * só a conta dona, só quando a situação deixa (a mesma regra do botão), gravação condicional
 * (dois cliques = uma desistência), e na mesma transação o aviso ao dono e a confirmação por
 * e-mail à cliente, pela fila, que leva só o número do pedido.
 */
let payload: Payload
const startedAt = new Date()
const PASSWORD = 'senha-da-cliente-123'
let n = 0

type Account = { user: User; token: string }

async function account(roles: ('admin' | 'customer')[] = ['customer']): Promise<Account> {
  const email = `desiste-${Date.now()}-${++n}@exemplo.com.br`
  const user = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles },
    // Num banco sem contas, a 1ª viraria admin.
    context: { publicSignup: true },
  })
  const res = await handleEndpoints({
    config,
    request: new Request('http://localhost:3000/api/users/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  })
  const token = cookieToken(res)
  return { user, token }
}

/** Pedido pago da conta, como a liquidação o deixa (as marcas, direto no banco, como ela). */
async function order(owner: User, marks: Partial<Order> = {}) {
  const created = await payload.create({
    collection: 'orders',
    data: {
      customer: owner.id,
      amount: 5000,
      currency: 'BRL',
      status: 'processing',
      items: [{ quantity: 1, title: 'Guia de proteção', unitPrice: 5000 }],
      ...storedCheckoutData(),
    },
  })
  if (Object.keys(marks).length > 0) {
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: created.id } },
      data: marks,
    })
  }
  return created
}

/** Espera uma consulta do banco de teste parada esperando uma trava (até 10 s). */
async function waitForLockWait() {
  const db = (payload.db as unknown as PostgresAdapter).drizzle
  for (let tries = 0; tries < 200; tries++) {
    const { rows } = await db.execute(
      sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike 'update "orders"%'`,
    )
    if ((rows[0] as { n: number }).n > 0) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('a desistência não chegou a esperar a trava')
}

const stored = (id: number) =>
  payload.db.findOne<Order>({ collection: 'orders', where: { id: { equals: id } } })

/** As tarefas da fila deste pedido (aviso ao dono e confirmação à cliente). */
async function jobsOf(orderId: number) {
  const { docs } = await payload.find({
    collection: 'payload-jobs',
    where: { taskSlug: { in: [OWNER_ALERT_TASK, CUSTOMER_WITHDRAWAL_TASK] } },
    limit: 500,
    depth: 0,
    overrideAccess: true,
  })
  return docs
    .filter((job) => (job.input as { order?: number }).order === orderId)
    .map((job) => ({ task: job.taskSlug, input: job.input, queue: job.queue }))
}

const post = (body: unknown, token?: string, headers: Record<string, string> = {}) =>
  withdrawRoute(
    new Request('http://localhost:3000/conta/desistencia', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `JWT ${token}` } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

beforeAll(async () => {
  payload = await getPayload({ config })
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => deleteDocsCreatedSince(startedAt))

describe('POST /conta/desistencia', () => {
  // O `auth` do Payload engole a falha do banco e diz "sem conta" (P-1323).
  test('o banco falha ao ler a conta: 503, nunca "sem login"', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('banco fora'))
    vi.spyOn(payload.db, 'find').mockImplementation(down)
    vi.spyOn(payload.db, 'findOne').mockImplementation(down)
    const res = await post({ pedido: mine.code }, token)
    vi.restoreAllMocks()
    expect(res.status).toBe(503)
  })

  test('grava a desistência, com o motivo e a hora do servidor; o aviso ao dono e a confirmação vão juntos pela fila', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    const before = Date.now()
    const res = await post({ pedido: mine.code, motivo: 'mudei-de-ideia' }, token)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = await res.json()
    expect(body).toEqual({ ok: true, pedido: mine.code, em: expect.any(String), nova: true })
    const at = Date.parse(body.em)
    expect(at).toBeGreaterThanOrEqual(before - 1000)
    expect(at).toBeLessThanOrEqual(Date.now() + 1000)

    const row = await stored(mine.id)
    expect(row?.withdrawalRequestedAt).toBe(body.em)
    expect(row?.withdrawalReason).toBe('mudei-de-ideia')
    expect(orderSituation(row!).key).toBe('withdrawalRequested')
    expect(await jobsOf(mine.id)).toEqual(
      expect.arrayContaining([
        {
          task: OWNER_ALERT_TASK,
          input: { kind: 'desistencia', order: mine.id },
          queue: 'pagamentos',
        },
        { task: CUSTOMER_WITHDRAWAL_TASK, input: { order: mine.id }, queue: 'pagamentos' },
      ]),
    )
    expect(await jobsOf(mine.id)).toHaveLength(2)
  })

  test('repetir devolve a mesma confirmação, sem gravar nem mandar de novo; o código em minúsculas vale', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    const first = await (await post({ pedido: mine.code }, token)).json()
    const again = await post({ pedido: mine.code!.toLowerCase(), motivo: 'outro' }, token)
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ ...first, nova: false })
    expect((await stored(mine.id))?.withdrawalReason ?? null).toBeNull()
    expect(await jobsOf(mine.id)).toHaveLength(2)
  })

  test('dois cliques ao mesmo tempo: uma desistência só, uma confirmação só', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => post({ pedido: mine.code }, token)),
    )
    const bodies = await Promise.all(responses.map((res) => res.json()))
    expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200])
    expect(bodies.filter((body) => body.nova)).toHaveLength(1)
    expect(new Set(bodies.map((body) => body.em)).size).toBe(1)
    expect(await jobsOf(mine.id)).toHaveLength(2)
  })

  test('pedido de outra conta, que não existe ou endereço torto: o mesmo 404, nada gravado', async () => {
    const ana = await account()
    const bia = await account()
    const hers = await order(bia.user)
    for (const pedido of [hers.code!, 'ZZZ-ZZZZ', String(hers.id), '<script>']) {
      const res = await post({ pedido }, ana.token)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: WITHDRAWAL_MESSAGES.notFound })
    }
    expect((await stored(hers.id))?.withdrawalRequestedAt ?? null).toBeNull()
    expect(await jobsOf(hers.id)).toEqual([])
  })

  test('a conta do dono (admin) não desiste: o mesmo 404', async () => {
    const admin = await account(['admin'])
    const own = await order(admin.user)
    const res = await post({ pedido: own.code }, admin.token)
    expect(res.status).toBe(404)
    expect((await stored(own.id))?.withdrawalRequestedAt ?? null).toBeNull()
  })

  test('situação que não deixa (estorno, contestação, problema interno, cancelado): 409, nada gravado', async () => {
    const { user, token } = await account()
    for (const marks of [
      { paymentIssue: PAYMENT_ISSUES.refunded },
      { paymentIssue: PAYMENT_ISSUES.partiallyRefunded },
      { paymentIssue: PAYMENT_ISSUES.chargedBack },
      { stockIssue: 'pago sem estoque' },
      { status: 'cancelled' as const },
      { status: 'refunded' as const },
    ]) {
      const mine = await order(user, marks)
      const res = await post({ pedido: mine.code }, token)
      expect(res.status, JSON.stringify(marks)).toBe(409)
      expect(await res.json()).toEqual({ error: WITHDRAWAL_MESSAGES.refused })
      expect((await stored(mine.id))?.withdrawalRequestedAt ?? null).toBeNull()
      expect(await jobsOf(mine.id)).toEqual([])
    }
  })

  test('sem login: 401; corpo fora do formato: 400; motivo fora da lista: 400', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    expect((await post({ pedido: mine.code })).status).toBe(401)
    for (const body of [
      'não é json',
      {},
      { pedido: '' },
      { pedido: 7 },
      { pedido: 'x'.repeat(41) },
      { pedido: mine.code, motivo: 'defeito' },
      { pedido: mine.code, motivo: 'toString' },
    ]) {
      const res = await post(body, token)
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.invalid })
    }
    expect((await stored(mine.id))?.withdrawalRequestedAt ?? null).toBeNull()
  })

  test('de outro site (D-0052): 403, nada gravado; da própria loja, vale', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    for (const headers of [
      { 'Sec-Fetch-Site': 'cross-site' } as Record<string, string>,
      { 'Sec-Fetch-Site': 'same-site' },
      { Origin: 'https://outro-site.example' },
    ]) {
      const res = await post({ pedido: mine.code }, token, headers)
      expect(res.status, JSON.stringify(headers)).toBe(403)
    }
    expect((await stored(mine.id))?.withdrawalRequestedAt ?? null).toBeNull()
    const own = await post({ pedido: mine.code }, token, { 'Sec-Fetch-Site': 'same-origin' })
    expect(own.status).toBe(200)
  })

  test('a fila falha: nada gravado, 503 com o texto da loja, e o log sem dado do pedido', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    vi.spyOn(payload.jobs, 'queue').mockRejectedValue(new Error(`fila fora ${mine.code}`))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await post({ pedido: mine.code }, token)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.unavailable })
    expect((await stored(mine.id))?.withdrawalRequestedAt ?? null).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(mine.code!)
  })
})

describe('a regra da gravação é a mesma do botão', () => {
  const statuses = ['processing', 'completed', 'cancelled', 'refunded', null] as const
  const stockIssues = [null, '', 'pago sem estoque'] as const
  const paymentIssues = [null, ...Object.values(PAYMENT_ISSUES)] as const
  // O alerta de fraude: sem ele, com ele, e com ele liberado pelo dono (F5).
  const fraudMarks = [
    {},
    { fraudAlertAt: '2027-01-02T10:00:00.000Z' },
    { fraudAlertAt: '2027-01-02T10:00:00.000Z', fraudReleasedAt: '2027-01-02T11:00:00.000Z' },
  ] as const

  test('em toda combinação de status e marcas, grava só quando a situação mostra o botão', async () => {
    const owner = (await account()).user
    const mismatches: string[] = []
    for (const status of statuses) {
      for (const stockIssue of stockIssues) {
        for (const paymentIssue of paymentIssues) {
          for (const fraud of fraudMarks) {
            const marks = { status, stockIssue, paymentIssue, ...fraud }
            const mine = await order(owner, marks)
            const expected = orderSituation(marks).canWithdraw
            const { result } = await requestWithdrawal(payload, owner.id, mine.code!)
            const wrote = result.status === 'done' && result.first
            if (wrote !== expected) mismatches.push(JSON.stringify({ ...marks, expected, wrote }))
          }
        }
      }
    }
    expect(mismatches).toEqual([])
  })
})

describe('estorno e desistência ao mesmo tempo', () => {
  test('o estorno gravado no meio (linha travada) barra a desistência, e a marca fica', async () => {
    const { user } = await account()
    const mine = await order(user)
    // Como a liquidação do estorno: a marca numa transação ainda aberta (a linha fica travada).
    const refund = await createLocalReq({}, payload)
    await initTransaction(refund)
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: mine.id } },
      data: { paymentIssue: PAYMENT_ISSUES.refunded },
      req: refund,
    })
    const pending = requestWithdrawal(payload, user.id, mine.code!)
    // A desistência chegou ao banco e espera a trava da linha (não só "depois do commit").
    await waitForLockWait()
    await commitTransaction(refund)
    expect((await pending).result).toEqual({ status: 'refused' })
    const row = await stored(mine.id)
    expect(row?.paymentIssue).toBe(PAYMENT_ISSUES.refunded)
    expect(row?.withdrawalRequestedAt ?? null).toBeNull()
  })

  // B9 do item 7: sem prazo, a cliente ficaria parada até a hospedagem cortar a rota (120 s).
  test('a linha presa além do prazo: 503 com "tente de novo", nada gravado; solta, a desistência vale', async () => {
    const { user, token } = await account()
    const mine = await order(user)
    const holder = await createLocalReq({}, payload)
    await initTransaction(holder)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: mine.id } },
        data: { status: 'completed' },
        req: holder,
      })
      // A linha só é solta depois desta resposta: sem o prazo, o teste ficaria preso aqui.
      const res = await post({ pedido: mine.code }, token)
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ error: ACCOUNT_MESSAGES.unavailable })
      expect(log.mock.calls[0]?.[1]).toMatchObject({ code: '57014' })
    } finally {
      await commitTransaction(holder)
    }
    expect((await stored(mine.id))?.withdrawalRequestedAt ?? null).toBeNull()
    expect(await jobsOf(mine.id)).toHaveLength(0)
    expect((await post({ pedido: mine.code }, token)).status).toBe(200)
    expect(await jobsOf(mine.id)).toHaveLength(2)
  })

  test('o estorno que chega depois não apaga a desistência (e a situação mostra o estorno)', async () => {
    const { user } = await account()
    const mine = await order(user)
    const { result } = await requestWithdrawal(payload, user.id, mine.code!)
    expect(result).toMatchObject({ status: 'done', first: true })
    // A mesma gravação da liquidação do estorno (`applyIssue` em settle.ts).
    await payload.db.updateOne({
      collection: 'orders',
      where: { id: { equals: mine.id } },
      data: { paymentIssue: PAYMENT_ISSUES.refunded },
    })
    const row = await stored(mine.id)
    expect(row?.withdrawalRequestedAt).toBe((result as { at: string }).at)
    expect(row?.paymentIssue).toBe(PAYMENT_ISSUES.refunded)
    expect(orderSituation(row!).key).toBe('refunded')
    // Repetir depois do estorno devolve a mesma confirmação (a prova dela), sem e-mail novo.
    expect((await requestWithdrawal(payload, user.id, mine.code!)).result).toEqual({
      ...result,
      first: false,
    })
    expect(await jobsOf(mine.id)).toHaveLength(2)
  })
})

describe('os e-mails', () => {
  test('a confirmação vai à conta da cliente: o código, a data e a hora, o link; nunca o nome dos produtos', async () => {
    const { user } = await account()
    const mine = await order(user)
    const { result } = await requestWithdrawal(payload, user.id, mine.code!)
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined as never)
    await sendCustomerWithdrawal(await createLocalReq({}, payload), { order: mine.id }, 1)
    expect(send).toHaveBeenCalledTimes(1)
    const message = send.mock.calls[0]![0] as { to: string; subject: string; text: string }
    expect(message.to).toBe(user.email)
    expect(message.subject).toBe(CUSTOMER_WITHDRAWAL_EMAIL.subject(mine.code!))
    expect(message.subject).toContain(mine.code)
    expect(message.text).toMatch(
      new RegExp(
        `pedido ${mine.code} em \\d{1,2} de [a-zç]+ de \\d{4} às \\d{2}:\\d{2} \\(horário de Brasília\\)`,
      ),
    )
    expect(message.text).toMatch(new RegExp(`http\\S+/orders/${mine.code}`))
    expect(`${message.subject}\n${message.text}`).not.toMatch(/Guia de proteção/)
    expect(result).toMatchObject({ status: 'done' })
  })

  test('a nova tentativa da fila leva a mesma chave anti-repetição (B1), sem o endereço nela', async () => {
    const { user } = await account()
    const mine = await order(user)
    await requestWithdrawal(payload, user.id, mine.code!)
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined as never)
    for (const job of [7, 7, 8]) {
      await sendCustomerWithdrawal(await createLocalReq({}, payload), { order: mine.id }, job)
    }
    const [first, retry, other] = send.mock.calls.map(
      ([message]) => (message as { headers: Record<string, string> }).headers['Idempotency-Key'],
    )
    expect(first).toBe('confirmarDesistencia/7')
    expect(retry).toBe(first)
    expect(other).not.toBe(first)
  })

  test('sem a desistência gravada: falha (a fila tenta de novo), nada enviado', async () => {
    const { user } = await account()
    const mine = await order(user)
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined as never)
    await expect(
      sendCustomerWithdrawal(await createLocalReq({}, payload), { order: mine.id }, 1),
    ).rejects.toThrow('Desistência: pedido sem a desistência gravada')
    expect(send).not.toHaveBeenCalled()
  })

  test('o aviso ao dono diz o que fazer: o prazo, a devolução, o reembolso e o estoque', () => {
    const { subject, body } = OWNER_ALERTS.desistencia
    expect(subject).toBe('cliente desistiu da compra')
    expect(body).toMatch(/7 dias/)
    expect(body).toMatch(/reembolse/)
    expect(body).toMatch(/estoque/)
  })
})

describe('os campos da desistência são do servidor', () => {
  test('a cliente não lê nem grava pela API; salvar o pedido no painel não apaga', async () => {
    const { user, token } = await account()
    const admin = await account(['admin'])
    const mine = await order(user)
    await requestWithdrawal(payload, user.id, mine.code!, 'comprei-errado')

    const asCustomer = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/orders/${mine.id}?depth=2`, {
        headers: { Authorization: `JWT ${token}` },
      }),
    })
    const seen = await asCustomer.json()
    expect(seen.id).toBe(mine.id)
    expect(seen).not.toHaveProperty('withdrawalRequestedAt')
    expect(seen).not.toHaveProperty('withdrawalReason')

    const patch = await handleEndpoints({
      config,
      request: new Request(`http://localhost:3000/api/orders/${mine.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `JWT ${admin.token}` },
        body: JSON.stringify({ withdrawalRequestedAt: null, withdrawalReason: null }),
      }),
    })
    expect(patch.status).toBe(200)
    const row = await stored(mine.id)
    expect(row?.withdrawalRequestedAt).toEqual(expect.any(String))
    expect(row?.withdrawalReason).toBe('comprei-errado')
  })

  test('salvar no painel com uma marca ainda sendo gravada: o salvar espera a trava da linha, e a marca fica', async () => {
    const { user } = await account()
    const admin = await account(['admin'])
    const mine = await order(user)
    // A loja grava a marca (um estorno) e ainda não fechou a transação dela.
    const marking = await createLocalReq({}, payload)
    await initTransaction(marking)
    let answered = false
    let saving: Promise<unknown>
    try {
      await payload.db.updateOne({
        collection: 'orders',
        where: { id: { equals: mine.id } },
        data: { paymentIssue: PAYMENT_ISSUES.refunded },
        req: marking,
      })
      saving = payload
        .update({
          collection: 'orders',
          id: mine.id,
          data: { status: 'completed' },
          user: admin.user,
          overrideAccess: false,
        })
        .finally(() => (answered = true))
      // O sinal: o salvar chegou ao banco e espera a trava da linha do pedido.
      await waitForLockWait()
      expect(answered).toBe(false)
    } finally {
      await commitTransaction(marking)
    }
    await saving
    expect(await stored(mine.id)).toMatchObject({
      status: 'completed',
      paymentIssue: PAYMENT_ISSUES.refunded,
    })
  })

  test('salvar com conta sem achar a linha do pedido é recusado: as marcas da tela não passam', async () => {
    const admin = await account(['admin'])
    const withUser = await createLocalReq({ user: admin.user }, payload)
    const args = (originalDoc: object, req = withUser) =>
      ({ data: { stockIssue: null }, operation: 'update', originalDoc, req }) as never
    await expect(keepServerMarks(args({ id: 999_999_999 }))).rejects.toThrow()
    await expect(keepServerMarks(args({}))).rejects.toThrow()
    // Código do servidor sem conta (a liquidação) grava o que mandar.
    expect(await keepServerMarks(args({}, await createLocalReq({}, payload)))).toEqual({
      stockIssue: null,
    })
  })

  test('salvar no painel com a desistência gravada no meio (depois da leitura do painel): ela fica', async () => {
    const { user } = await account()
    const admin = await account(['admin'])
    const mine = await order(user)
    const findOne = payload.db.findOne.bind(payload.db)
    let raced = false
    // O painel lê o pedido; antes de ele gravar, a desistência (e um estorno) entram por fora.
    vi.spyOn(payload.db, 'findOne').mockImplementation((async (
      args: Parameters<typeof findOne>[0],
    ) => {
      const doc = await findOne(args)
      if (args.collection === 'orders' && !raced) {
        raced = true
        await payload.db.updateOne({
          collection: 'orders',
          where: { id: { equals: mine.id } },
          data: {
            withdrawalRequestedAt: '2026-12-15T14:32:00.000Z',
            withdrawalReason: 'outro',
            paymentIssue: PAYMENT_ISSUES.partiallyRefunded,
            stockIssue: 'pago sem estoque',
          },
        })
      }
      return doc
    }) as typeof findOne)
    await payload.update({
      collection: 'orders',
      id: mine.id,
      data: { status: 'completed' },
      user: admin.user,
      overrideAccess: false,
    })
    expect(raced).toBe(true)
    vi.mocked(payload.db.findOne).mockRestore()
    expect(await stored(mine.id)).toMatchObject({
      status: 'completed',
      withdrawalRequestedAt: '2026-12-15T14:32:00.000Z',
      withdrawalReason: 'outro',
      paymentIssue: PAYMENT_ISSUES.partiallyRefunded,
      stockIssue: 'pago sem estoque',
    })
  })
})
