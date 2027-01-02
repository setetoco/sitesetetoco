// @vitest-environment node
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { canRunJobs } from '@/payments/jobs/access'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import {
  CHARGEBACK_NOTICE_TASK,
  CUSTOMER_WITHDRAWAL_TASK,
  FRAUD_ALERT_TASK,
  OTHER_PIX_TASK,
  OWNER_ALERT_TASK,
  PAYMENT_CHECK_TASK,
  PAYMENT_QUEUE,
} from '@/payments/jobs/names'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { clearPaymentJobs } from '../helpers/paymentQueue'
import { runOtherPix } from '@/payments/jobs/otherPixTask'
import type { MercadoPagoGateway } from '@/payments/mercadopago/client'

/** O `after` do Next, capturado: o teste decide quando a função dele roda. */
const afterCalls = vi.hoisted(() => ({ fns: [] as Array<() => Promise<void>>, throws: false }))
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (fn: () => Promise<void>) => {
    if (afterCalls.throws) throw new Error('`after` was called outside a request scope')
    afterCalls.fns.push(fn)
  },
}))

/**
 * Parte 2.1 do checkout: a fila do pagamento (Jobs do Payload). Quem roda a fila pela rota
 * (`/api/payload-jobs/run`), a fila ligada na configuração e o "adiantar" depois da resposta.
 */
let payload: Payload
const startedAt = new Date()
const SECRET = 'segredo-do-agendador-de-teste-0123456789'

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

beforeEach(async () => {
  afterCalls.fns = []
  afterCalls.throws = false
  await clearPaymentJobs(payload)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const ADMIN = { id: 1, collection: 'users', roles: ['admin'] }
const CUSTOMER = { id: 2, collection: 'users', roles: ['customer'] }

/** Pedido local com o usuário e o cabeçalho de autorização dados. */
async function requestAs(user: object | null, authorization?: string): Promise<PayloadRequest> {
  const req = await createLocalReq({}, payload)
  req.user = user as PayloadRequest['user']
  req.headers = new Headers(authorization === undefined ? {} : { authorization })
  return req
}

describe('quem roda a fila (canRunJobs)', () => {
  test('o admin roda', async () => {
    expect(canRunJobs({ req: await requestAs(ADMIN) })).toBe(true)
  })

  test('a cliente logada não roda (o padrão do Payload deixaria)', async () => {
    vi.stubEnv('CRON_SECRET', SECRET)
    expect(canRunJobs({ req: await requestAs(CUSTOMER) })).toBe(false)
  })

  test('sem login, com o segredo do agendador certo: roda', async () => {
    vi.stubEnv('CRON_SECRET', SECRET)
    expect(canRunJobs({ req: await requestAs(null, `Bearer ${SECRET}`) })).toBe(true)
  })

  test.each([
    ['segredo errado', `Bearer ${SECRET}x`],
    ['segredo sem o "Bearer"', SECRET],
    ['só o começo do segredo', `Bearer ${SECRET.slice(0, 10)}`],
    ['sem cabeçalho', undefined],
  ])('sem login, %s: não roda', async (_name, authorization) => {
    vi.stubEnv('CRON_SECRET', SECRET)
    expect(canRunJobs({ req: await requestAs(null, authorization) })).toBe(false)
  })

  test.each([
    ['sem CRON_SECRET', undefined],
    ['CRON_SECRET vazio', ''],
    ['CRON_SECRET só com espaços', '   '],
  ])('%s: o "Bearer" vazio não roda, só o admin', async (_name, value) => {
    vi.stubEnv('CRON_SECRET', value)
    expect(canRunJobs({ req: await requestAs(null, 'Bearer ') })).toBe(false)
    expect(canRunJobs({ req: await requestAs(null, 'Bearer undefined') })).toBe(false)
    expect(canRunJobs({ req: await requestAs(ADMIN) })).toBe(true)
  })
})

describe('a rota /api/payload-jobs/run', () => {
  const runEndpoint = () => {
    const jobs = payload.config.collections.find((c) => c.slug === 'payload-jobs')
    const endpoint = (jobs?.endpoints || []).find((e) => e.path === '/run' && e.method === 'get')
    if (!endpoint) throw new Error('rota /run da fila não encontrada')
    return endpoint.handler
  }

  test('a cliente logada recebe 401 e a fila não roda', async () => {
    vi.stubEnv('CRON_SECRET', SECRET)
    const run = vi.spyOn(payload.jobs, 'run')
    const req = await requestAs(CUSTOMER)
    req.query = { queue: PAYMENT_QUEUE }
    expect((await runEndpoint()(req)).status).toBe(401)
    expect(run).not.toHaveBeenCalled()
  })

  test('o agendador com o segredo recebe 200, e a mesma chamada agenda a conferência periódica', async () => {
    vi.stubEnv('CRON_SECRET', SECRET)
    // A conferência agendada leria o MP de verdade: aqui só se confere que a rota agenda.
    const schedule = vi.spyOn(payload.jobs, 'handleSchedules').mockResolvedValue({} as never)
    const req = await requestAs(null, `Bearer ${SECRET}`)
    req.query = { queue: PAYMENT_QUEUE }
    expect((await runEndpoint()(req)).status).toBe(200)
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({ queue: PAYMENT_QUEUE }))
  })
})

describe('a fila ligada na configuração', () => {
  test('acesso: rodar pelo canRunJobs; enfileirar e cancelar, só o admin', async () => {
    const access = payload.config.jobs.access!
    expect(access.run).toBe(canRunJobs)
    const customer = await requestAs(CUSTOMER)
    const admin = await requestAs(ADMIN)
    expect(await access.queue!({ req: customer })).toBe(false)
    expect(await access.cancel!({ req: customer })).toBe(false)
    expect(await access.queue!({ req: admin })).toBe(true)
    expect(await access.cancel!({ req: admin })).toBe(true)
  })

  test('a tarefa "outros Pix" está lá, com 5 tentativas e espera crescente', () => {
    const task = payload.config.jobs.tasks?.find((t) => t.slug === OTHER_PIX_TASK)
    expect(task?.retries).toEqual({ attempts: 5, backoff: { type: 'exponential', delay: 30_000 } })
  })

  test('uma tarefa por carrinho de cada vez (a do `after` e a do agendador não cancelam o mesmo Pix 2 vezes)', () => {
    expect(payload.config.jobs.enableConcurrencyControl).toBe(true)
    const task = payload.config.jobs.tasks?.find((t) => t.slug === OTHER_PIX_TASK)
    const concurrency = task?.concurrency as
      | { exclusive?: boolean; key: (args: { input: { cart: number }; queue: string }) => string }
      | undefined
    expect(concurrency?.exclusive ?? true).toBe(true)
    expect(concurrency?.key({ input: { cart: 7 }, queue: PAYMENT_QUEUE })).toBe('outrosPix:7')
  })

  test('o servidor do e2e e do perf (banco de teste) não roda a fila sozinho, nem com `next start`; sem a variável, roda', async () => {
    const shouldAutoRun = payload.config.jobs.shouldAutoRun!
    const autoRun = payload.config.jobs.autoRun as (
      p: Payload,
    ) => Array<{ disableScheduling: boolean }>
    vi.stubEnv('NODE_ENV', 'development')
    expect(await shouldAutoRun(payload)).toBe(true)
    vi.stubEnv('PAYMENT_QUEUE_AUTORUN_OFF', '1')
    expect(await shouldAutoRun(payload)).toBe(false)
    // O perf sobe com `next start` (NODE_ENV=production) e o banco de teste.
    vi.stubEnv('NODE_ENV', 'production')
    expect(await shouldAutoRun(payload)).toBe(false)
    expect(autoRun(payload)[0]!.disableScheduling).toBe(true)
    vi.stubEnv('PAYMENT_QUEUE_AUTORUN_OFF', '')
    expect(await shouldAutoRun(payload)).toBe(true)
  })

  test('roda sozinha a cada minuto na fila do pagamento, menos nos testes', async () => {
    const autoRun = payload.config.jobs.autoRun as (p: Payload) => unknown
    // Sem rodar sozinha, também não agenda: o cron do autoRun agenda antes de perguntar se roda.
    expect(autoRun(payload)).toEqual([
      { cron: '* * * * *', queue: PAYMENT_QUEUE, limit: 20, disableScheduling: true },
    ])
    vi.stubEnv('NODE_ENV', 'production')
    expect(autoRun(payload)).toEqual([
      { cron: '* * * * *', queue: PAYMENT_QUEUE, limit: 20, disableScheduling: false },
    ])
    vi.stubEnv('NODE_ENV', 'test')
    const shouldAutoRun = payload.config.jobs.shouldAutoRun!
    expect(await shouldAutoRun(payload)).toBe(false)
    vi.stubEnv('NODE_ENV', 'production')
    expect(await shouldAutoRun(payload)).toBe(true)
  })

  test('a fila roda de verdade: a tarefa de um carrinho sem Pix aberto termina e sai da fila', async () => {
    vi.stubEnv('MERCADOPAGO_ACCESS_TOKEN', 'TEST-token-falso-da-fila')
    await payload.jobs.queue({
      task: OTHER_PIX_TASK,
      queue: PAYMENT_QUEUE,
      input: { cart: 999_999_999, paid: 999_999_999 },
    })
    await payload.jobs.run({ queue: PAYMENT_QUEUE })
    const { totalDocs } = await payload.count({ collection: 'payload-jobs', overrideAccess: true })
    expect(totalDocs).toBe(0)
  })
})

test('a rodada da fila divide o mesmo `req` entre as tarefas: "outros Pix" não muda o contexto dele', async () => {
  const req = await createLocalReq({}, payload)
  await runOtherPix(req, {} as MercadoPagoGateway, { cart: 999_999_999, paid: 999_999_999 })
  expect(req.context.paymentSource).toBeUndefined()
})

describe('adiantar a fila depois da resposta (kickPaymentQueue)', () => {
  test('agenda no `after` uma rodada da fila do pagamento, sem rodar antes da resposta', async () => {
    const run = vi.spyOn(payload.jobs, 'run').mockResolvedValue({} as never)
    kickPaymentQueue(payload)
    expect(run).not.toHaveBeenCalled()
    expect(afterCalls.fns).toHaveLength(1)
    await afterCalls.fns[0]!()
    expect(run).toHaveBeenCalledWith({
      queue: PAYMENT_QUEUE,
      limit: 5,
      where: {
        taskSlug: {
          // O alerta de fraude e a contestação também: leem o Mercado Pago logo depois da resposta, e o
          // e-mail ao dono que elas põem na fila sai na rodada seguinte do agendador.
          in: [
            OTHER_PIX_TASK,
            OWNER_ALERT_TASK,
            CUSTOMER_WITHDRAWAL_TASK,
            CHARGEBACK_NOTICE_TASK,
            FRAUD_ALERT_TASK,
          ],
        },
      },
    })
  })

  test('nunca roda a conferência periódica no `after` de um pedido (pode levar minutos): ela espera o agendador', async () => {
    await payload.jobs.queue({ task: PAYMENT_CHECK_TASK, queue: PAYMENT_QUEUE, input: {} })
    kickPaymentQueue(payload)
    await afterCalls.fns[0]!()
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: PAYMENT_CHECK_TASK } },
      overrideAccess: true,
    })
    expect(docs).toHaveLength(1)
    expect(docs[0]!.processing).toBe(false)
    expect(docs[0]!.completedAt ?? null).toBeNull()
  })

  test('a rodada falha: só um aviso no log, nada sobe', async () => {
    vi.spyOn(payload.jobs, 'run').mockRejectedValue(new Error('banco fora'))
    const warn = vi.spyOn(payload.logger, 'warn')
    kickPaymentQueue(payload)
    await expect(afterCalls.fns[0]!()).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Fila do pagamento: falha ao adiantar (o agendador roda depois)',
      }),
    )
  })

  test('fora de um pedido do Next (o `after` recusa): nada sobe', () => {
    afterCalls.throws = true
    expect(() => kickPaymentQueue(payload)).not.toThrow()
  })
})
