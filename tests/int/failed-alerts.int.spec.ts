// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { _internal_jobSystemGlobals, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { clearExpiredLimits } from '@/lib/rateLimit'
import { failedAlerts } from '@/payments/jobs/failedAlerts'
import { CUSTOMER_WITHDRAWAL_TASK, OWNER_ALERT_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import type { OwnerAlertInput } from '@/payments/jobs/ownerAlert'
import type { Order, User } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { clearPaymentJobs } from '../helpers/paymentQueue'
import { sessionToken } from '../helpers/session'

/**
 * A1 do item 7 (P-2473, P-2442): o aviso por e-mail que a fila desistiu de mandar aparece no painel,
 * que não depende de e-mail, até o dono apertar "Já resolvi".
 */
let payload: Payload
const startedAt = new Date()
const stamp = startedAt.getTime()
const PASSWORD = 'senha-longa-do-dono-de-teste'
const DAY = 24 * 60 * 60_000
const realDate = _internal_jobSystemGlobals.getCurrentDate
let admin: string
let customer: string
let client: User

async function account(name: string, roles: User['roles']) {
  const email = `${name}-avisos-${stamp}@exemplo.com.br`
  const user = await payload.create({
    collection: 'users',
    data: { email, password: PASSWORD, roles },
    context: { publicSignup: true },
  })
  return { user, token: await sessionToken(payload, { email, password: PASSWORD }) }
}

beforeAll(async () => {
  payload = await getPayload({ config })
  admin = (await account('dono', ['admin'])).token
  const created = await account('cliente', ['customer'])
  customer = created.token
  client = created.user
})
afterAll(() => deleteDocsCreatedSince(startedAt))
beforeEach(async () => {
  await clearPaymentJobs(payload)
  await (payload.db as unknown as PostgresAdapter).drizzle.execute(
    sql`delete from rate_limits where key like 'alertResolved:%'`,
  )
  // Cada falha da fila vai ao log do Payload, com a pilha.
  vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  _internal_jobSystemGlobals.getCurrentDate = realDate
  vi.restoreAllMocks()
})

async function withdrawnOrder() {
  const order = await payload.create({
    collection: 'orders',
    data: {
      customer: client.id,
      amount: 5000,
      currency: 'BRL',
      status: 'processing',
      items: [{ quantity: 1, title: 'Guia de proteção', unitPrice: 5000 }],
    } as never,
  })
  await payload.db.updateOne({
    collection: 'orders',
    where: { id: { equals: order.id } },
    data: { withdrawalRequestedAt: new Date().toISOString() },
  })
  return order as Order
}

/** Uma tarefa de e-mail já fechada com erro, como a fila a deixa. */
async function failedJob(
  input: OwnerAlertInput | { order: number },
  { task = OWNER_ALERT_TASK, data = {} }: { task?: string; data?: object } = {},
): Promise<number> {
  const { id } = await payload.jobs.queue({
    task: task as typeof OWNER_ALERT_TASK,
    queue: PAYMENT_QUEUE,
    input: input as never,
  })
  await payload.db.updateOne({
    collection: 'payload-jobs',
    where: { id: { equals: id } },
    data: { hasError: true, error: { name: 'Error', message: 'x', cancelled: false }, ...data },
  })
  return id as number
}

const resolve = (id: number | string, token: string | null, headers: Record<string, string> = {}) =>
  handleEndpoints({
    config,
    request: new Request(`http://localhost:3000/api/avisos-por-email/${id}/resolvido`, {
      method: 'POST',
      headers: { ...(token ? { Authorization: `JWT ${token}` } : {}), ...headers },
    }),
  })

/** A lista lida do banco (a leitura que falhou é provada à parte). */
const openAlerts = async () => {
  const result = await failedAlerts(payload)
  if (!result.ok) throw new Error('a lista não foi lida')
  return result.alerts
}

describe('a corrente inteira: o Resend fora enquanto a cliente desiste', () => {
  test('a confirmação e o aviso ao dono falham de vez: o painel mostra uma linha só, mesmo com o Resend de volta', async () => {
    const order = await withdrawnOrder()
    const send = vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error('Resend fora'))
    await payload.jobs.queue({
      task: CUSTOMER_WITHDRAWAL_TASK,
      queue: PAYMENT_QUEUE,
      input: { order: order.id },
    })
    // 6 tentativas de cada um; a fila anda 1 dia por rodada, para passar da espera crescente.
    for (let run = 1; run <= 14; run++) {
      _internal_jobSystemGlobals.getCurrentDate = () => new Date(Date.now() + run * DAY)
      await payload.jobs.run({ queue: PAYMENT_QUEUE })
    }
    // Os 2 falharam de vez.
    expect((await payload.count({ collection: 'payload-jobs' })).totalDocs).toBe(2)
    // O Resend voltou e outro e-mail saiu: o painel continua dizendo o que não chegou.
    send.mockResolvedValue(undefined as never)
    const alerts = await openAlerts()
    expect(alerts).toEqual([
      {
        id: expect.any(Number),
        subject: 'Confirmação da desistência à cliente',
        when: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/),
        links: [
          {
            label: `Pedido ${order.code} (nº ${order.id})`,
            url: expect.stringMatching(new RegExp(`/admin/collections/orders/${order.id}$`)),
          },
        ],
        payment: null,
      },
    ])
    // Um "Já resolvi" cobre os 2.
    expect((await resolve(alerts[0]!.id, admin)).status).toBe(200)
    expect(await openAlerts()).toEqual([])
  })
})

describe('a lista do painel', () => {
  test('o assunto, os links e o pagamento de cada aviso, do mais novo ao mais antigo', async () => {
    const first = await failedJob({ kind: 'aprovado-sem-pedido', transaction: 52, payment: 'ORD9' })
    const second = await failedJob({ kind: 'produto-sem-medidas', product: 12 })
    expect(await openAlerts()).toMatchObject([
      {
        id: second,
        subject: 'Produto sem peso ou medidas',
        links: [{ label: 'Produto nº 12' }],
        payment: null,
      },
      {
        id: first,
        subject: 'Pagamento aprovado sem pedido',
        links: [{ label: 'Tentativa nº 52' }],
        payment: 'Pagamento no Mercado Pago: ORD9',
      },
    ])
  })

  test('os números do Mercado Pago que o e-mail leva (alerta, reclamação, caso, prazo) também', async () => {
    await failedJob({ kind: 'reclamacao', claim: '77' })
    await failedJob({ kind: 'alerta-de-fraude-sem-pedido', notification: '55', payment: '9' })
    await failedJob({
      kind: 'contestacao-prazo',
      order: 1,
      payment: 'ORD9',
      chargebackCase: '111',
      deadline: '2027-01-12T03:59:59.000Z',
    })
    expect((await openAlerts()).map((a) => a.payment)).toEqual([
      'Pagamento no Mercado Pago: ORD9 · Número da contestação no Mercado Pago: 111 · Prazo das provas: 12/01/2027 às 00:59 (horário de Brasília)',
      'Pagamento no Mercado Pago: 9 · Número do alerta de fraude no Mercado Pago: 55',
      'Número da reclamação no Mercado Pago: 77',
    ])
  })

  test('fica de fora: o que ainda tenta, o cancelado pelo dono e a tarefa que não é e-mail', async () => {
    await failedJob({ kind: 'contestado', order: 1 }, { data: { hasError: false } })
    await failedJob(
      { kind: 'contestado', order: 1 },
      { data: { error: { name: 'Error', message: 'x', cancelled: true } } },
    )
    await failedJob({ kind: 'contestado', order: 1 }, { data: { taskSlug: 'outrosPix' } })
    expect(await openAlerts()).toEqual([])
  })

  test('um tipo que a loja não conhece mais aparece pelo nome, sem derrubar a lista', async () => {
    await failedJob({ kind: 'contestado' }, { data: { input: { kind: 'aviso-antigo' } } })
    await failedJob({ kind: 'contestado' }, { data: { input: { kind: 'toString' } } })
    expect((await openAlerts()).map(({ subject }) => subject)).toEqual(['ToString', 'Aviso-antigo'])
  })

  test('sem conseguir ler os pedidos: o aviso aparece do mesmo jeito, só com o número', async () => {
    const mine = await withdrawnOrder()
    await failedJob({ kind: 'contestado', order: mine.id })
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<typeof find>[0]) =>
      args.collection === 'orders'
        ? Promise.reject(Object.assign(new Error('select segredo'), { code: '57P01' }))
        : find(args)) as never)
    const [line] = await openAlerts()
    expect(line?.links.map(({ label }) => label)).toEqual([`Pedido nº ${mine.id}`])
    expect(error).toHaveBeenCalledWith({
      msg: 'Painel: falha ao ler o código dos pedidos dos avisos que não saíram',
      errorName: 'Error',
      code: '57P01',
    })
  })

  test('sem conseguir ler o banco: responde que não leu (e não "nenhum"), e o log diz, sem a mensagem do banco', async () => {
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    vi.spyOn(payload, 'find').mockRejectedValue(
      Object.assign(new Error('select segredo'), { code: '57P01' }),
    )
    expect(await failedAlerts(payload)).toEqual({ ok: false })
    expect(error).toHaveBeenCalledWith({
      msg: 'Painel: falha ao ler os avisos por e-mail que não saíram',
      errorName: 'Error',
      code: '57P01',
    })
  })
})

describe('"Já resolvi" (POST /api/avisos-por-email/:id/resolvido)', () => {
  test('o admin: some só aquele, repetir responde igual, e a tarefa e o erro ficam no banco', async () => {
    const one = await failedJob({ kind: 'contestado', order: 1 })
    const other = await failedJob({ kind: 'contestado', order: 1 })
    for (let i = 0; i < 2; i++) {
      const res = await resolve(one, admin)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
    expect((await openAlerts()).map(({ id }) => id)).toEqual([other])
    expect(await payload.findByID({ collection: 'payload-jobs', id: one })).toMatchObject({
      hasError: true,
    })
    // A limpeza de hora em hora não traz o aviso de volta.
    await clearExpiredLimits(payload)
    expect((await openAlerts()).map(({ id }) => id)).toEqual([other])
  })

  test('sem conta, a cliente e outro site: 403, e o aviso fica', async () => {
    const id = await failedJob({ kind: 'contestado', order: 1 })
    expect((await resolve(id, null)).status).toBe(403)
    expect((await resolve(id, customer)).status).toBe(403)
    expect((await resolve(id, admin, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect(await openAlerts()).toHaveLength(1)
  })

  test('id torto, tarefa que não existe, que ainda tenta ou que não é e-mail: 404', async () => {
    const trying = await failedJob({ kind: 'contestado', order: 1 }, { data: { hasError: false } })
    const other = await failedJob(
      { kind: 'contestado', order: 1 },
      { data: { taskSlug: 'outrosPix' } },
    )
    for (const id of ['abc', '0', '2147483648', '999999999', trying, other]) {
      expect((await resolve(id, admin)).status).toBe(404)
    }
  })
})
