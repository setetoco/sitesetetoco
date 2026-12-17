// @vitest-environment node
import { sql, type PostgresAdapter } from '@payloadcms/db-postgres'
import { _internal_jobSystemGlobals, createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  CUSTOMER_WITHDRAWAL_TASK,
  OTHER_PIX_TASK,
  OWNER_ALERT_TASK,
  PAYMENT_CHECK_TASK,
  PAYMENT_QUEUE,
} from '@/payments/jobs/names'
import { releaseStuckJobs } from '@/payments/jobs/stuckJobs'
import type { PayloadJob } from '@/payload-types'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

/**
 * A fila do pagamento desiste de uma tarefa (P-1161): a tarefa que derruba o processo no meio
 * (tempo-limite da hospedagem, queda) fica presa em `processing`, e a soltura dela conta como
 * uma tentativa. Passado o limite de tentativas da tarefa, ela fecha com erro e o aviso final
 * (o `onFail` dela) sai uma vez, como na falha comum.
 */
let payload: Payload
const startedAt = new Date()
const MIN = 60_000

beforeAll(async () => {
  payload = await getPayload({ config })
})
afterAll(() => deleteDocsCreatedSince(startedAt))
beforeEach(() => clearPaymentJobs(payload))
afterEach(() => vi.restoreAllMocks())

/** As tentativas da tarefa `outrosPix` (a 1ª e mais 5). */
const OTHER_PIX_RUNS = 6

const job = (id: number | string) =>
  payload.findByID({ collection: 'payload-jobs', id, depth: 0 }) as Promise<PayloadJob>

/** O processo caiu no meio da tarefa: `processing` ligado há `minutes` minutos. */
async function crash(id: number | string, minutes = 20) {
  const db = payload.db as unknown as PostgresAdapter
  await db.drizzle.execute(
    sql`update payload_jobs set processing = true, updated_at = now() - make_interval(mins => ${minutes}) where id = ${id}`,
  )
}

const queueOtherPix = async (cart = 3) =>
  (
    await payload.jobs.queue({
      task: OTHER_PIX_TASK,
      queue: PAYMENT_QUEUE,
      input: { cart, paid: 4 },
    })
  ).id

const release = async () => releaseStuckJobs(await createLocalReq({}, payload))

describe('tarefa que derruba o processo (presa em `processing`)', () => {
  test('cada soltura conta uma tentativa, no registro da própria tarefa', async () => {
    const id = await queueOtherPix()
    await crash(id)
    await release()
    const after = await job(id)
    expect(after.processing).toBe(false)
    expect(after.hasError).toBeFalsy()
    expect(after.totalTried).toBe(1)
    expect(after.log).toEqual([
      expect.objectContaining({ taskSlug: OTHER_PIX_TASK, taskID: '1', state: 'failed' }),
    ])
  })

  test('presa em todas as tentativas: na última fecha com erro e o aviso ao dono sai uma vez', async () => {
    const id = await queueOtherPix(31)
    const error = vi.spyOn(payload.logger, 'error')
    for (let run = 1; run <= OTHER_PIX_RUNS; run++) {
      await crash(id)
      await release()
      const last = run === OTHER_PIX_RUNS
      expect((await job(id)).hasError ?? false).toBe(last)
      expect(await queuedOwnerAlerts(payload)).toEqual(
        last ? [{ kind: 'pix-aberto', cart: 31 }] : [],
      )
    }
    const closed = await job(id)
    expect(closed.processing).toBe(false)
    expect(closed.totalTried).toBe(OTHER_PIX_RUNS)
    // Só o id e a tarefa no log, nunca a entrada (o carrinho fica no aviso ao dono).
    expect(error).toHaveBeenCalledWith({
      msg: 'Fila do pagamento: tarefa presa em todas as tentativas: fechada com erro',
      jobID: id,
      taskSlug: OTHER_PIX_TASK,
    })
    // Fechada: nem a fila a roda, nem a soltura a conta de novo.
    await payload.jobs.run({ queue: PAYMENT_QUEUE, where: { id: { equals: id } } })
    await crash(id)
    await release()
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'pix-aberto', cart: 31 }])
  })

  test('as solturas e as falhas comuns somam: a falha que fecha a conta é a última, com o aviso', async () => {
    // Pedido que não existe: a confirmação da desistência falha de verdade a cada rodada.
    const { id } = await payload.jobs.queue({
      task: CUSTOMER_WITHDRAWAL_TASK,
      queue: PAYMENT_QUEUE,
      input: { order: 999_999_999 },
    })
    for (let run = 1; run < 6; run++) {
      await crash(id)
      await release()
    }
    expect(await queuedOwnerAlerts(payload)).toEqual([])
    await payload.db.updateOne({
      collection: 'payload-jobs',
      where: { id: { equals: id } },
      data: { waitUntil: null },
    })
    await payload.jobs.run({ queue: PAYMENT_QUEUE, where: { id: { equals: id } } })
    const closed = await job(id)
    expect(closed.hasError).toBe(true)
    expect(closed.totalTried).toBe(6)
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'desistencia-sem-email', order: 999_999_999 },
    ])
  })

  test('duas solturas ao mesmo tempo (o agendador e o `autoRun`): conta uma vez só', async () => {
    const id = await queueOtherPix()
    await crash(id)
    await Promise.all([release(), release()])
    const after = await job(id)
    expect(after.totalTried).toBe(1)
    expect(after.log).toHaveLength(1)
  })

  test('a conferência periódica (sem novas tentativas) presa: fecha com erro na 1ª soltura', async () => {
    const { id } = await payload.jobs.queue({
      task: PAYMENT_CHECK_TASK,
      queue: PAYMENT_QUEUE,
      input: {},
    })
    await crash(id)
    await release()
    const after = await job(id)
    expect(after.processing).toBe(false)
    expect(after.hasError).toBe(true)
  })

  test('a tarefa já tinha terminado (a queda foi antes de fechar o job): solta sem contar', async () => {
    const id = await queueOtherPix()
    await payload.db.updateJobs({
      id,
      data: {
        log: {
          $push: {
            id: '0123456789abcdef01234567',
            taskSlug: OTHER_PIX_TASK,
            taskID: '1',
            state: 'succeeded',
            executedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            input: { cart: 3, paid: 4 },
            output: {},
          },
        },
      } as never,
      req: await createLocalReq({}, payload),
    })
    await crash(id)
    await release()
    const after = await job(id)
    expect(after.processing).toBe(false)
    expect(after.totalTried).toBe(0)
    expect(after.log).toHaveLength(1)
  })
})

/**
 * As rodadas de verdade da fila (`payload.jobs.run`), sem números inventados (P-1161): a tarefa
 * falha em todas, e o aviso final sai uma vez, na última. O relógio da fila anda 1 dia por
 * rodada, para passar da espera crescente entre as tentativas.
 */
describe('a tarefa falha em todas as rodadas da fila', () => {
  const realDate = _internal_jobSystemGlobals.getCurrentDate
  // Cada falha vai ao log do Payload, com a pilha: aqui, só se conta.
  beforeEach(() => {
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => {
    _internal_jobSystemGlobals.getCurrentDate = realDate
  })

  /** Roda só esta tarefa, `runs` vezes; depois de cada rodada, `check(rodada)`. */
  async function runRounds(
    id: number | string,
    runs: number,
    check: (run: number) => Promise<void>,
  ) {
    const start = Date.now()
    for (let run = 1; run <= runs; run++) {
      _internal_jobSystemGlobals.getCurrentDate = () => new Date(start + run * 24 * 60 * MIN)
      await payload.jobs.run({ queue: PAYMENT_QUEUE, where: { id: { equals: id } } })
      expect((await job(id)).totalTried).toBe(Math.min(run, OTHER_PIX_RUNS))
      await check(run)
    }
  }

  test('outros Pix: o aviso "Pix aberto" ao dono entra na fila uma vez, na 6ª falha', async () => {
    // A busca dos outros Pix do carrinho falha (banco fora): a tarefa falha de verdade.
    const find = payload.find.bind(payload)
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<typeof find>[0]) =>
      args.collection === 'transactions'
        ? Promise.reject(new Error('banco fora'))
        : find(args)) as typeof find)
    // P-1157 (item 3.4 da auditoria): a falha vai ao log como erro só na última tentativa; nas
    // do meio, como aviso.
    const error = vi.spyOn(payload.logger, 'error')
    const warn = vi.spyOn(payload.logger, 'warn')
    const FAILED = 'Falha ao buscar os outros Pix do carrinho comprado'
    const calls = (spy: typeof error) =>
      spy.mock.calls.filter(([arg]) => (arg as { msg?: string }).msg === FAILED).length
    const id = await queueOtherPix(41)
    await runRounds(id, OTHER_PIX_RUNS + 1, async (run) => {
      expect((await job(id)).hasError ?? false).toBe(run >= OTHER_PIX_RUNS)
      expect(await queuedOwnerAlerts(payload)).toEqual(
        run >= OTHER_PIX_RUNS ? [{ kind: 'pix-aberto', cart: 41 }] : [],
      )
      expect(calls(warn)).toBe(Math.min(run, OTHER_PIX_RUNS - 1))
      expect(calls(error)).toBe(run >= OTHER_PIX_RUNS ? 1 : 0)
    })
  })

  test('confirmação da desistência: o aviso ao dono entra na fila uma vez, na 6ª falha', async () => {
    // Pedido que não existe: o envio falha de verdade a cada rodada.
    const { id } = await payload.jobs.queue({
      task: CUSTOMER_WITHDRAWAL_TASK,
      queue: PAYMENT_QUEUE,
      input: { order: 999_999_998 },
    })
    await runRounds(id, OTHER_PIX_RUNS + 1, async (run) => {
      expect(await queuedOwnerAlerts(payload)).toEqual(
        run >= OTHER_PIX_RUNS ? [{ kind: 'desistencia-sem-email', order: 999_999_998 }] : [],
      )
    })
  })

  test('aviso ao dono: o alerta "falhou de vez" vai ao log uma vez, na 6ª falha', async () => {
    vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error('Resend fora'))
    const error = vi.spyOn(payload.logger, 'error')
    const { id } = await payload.jobs.queue({
      task: OWNER_ALERT_TASK,
      queue: PAYMENT_QUEUE,
      input: { kind: 'sem-estoque', order: 51 },
    })
    const finalAlerts = () =>
      error.mock.calls.filter(
        ([arg]) =>
          (arg as { msg?: string }).msg ===
          'ALERTA: o aviso ao dono por e-mail falhou de vez: conferir',
      )
    await runRounds(id, OTHER_PIX_RUNS + 1, async (run) => {
      expect(finalAlerts()).toHaveLength(run >= OTHER_PIX_RUNS ? 1 : 0)
    })
    expect(finalAlerts()[0]![0]).toEqual({
      msg: 'ALERTA: o aviso ao dono por e-mail falhou de vez: conferir',
      kind: 'sem-estoque',
      order: 51,
    })
  })
})
