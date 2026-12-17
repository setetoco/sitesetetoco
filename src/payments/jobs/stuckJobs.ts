import { randomBytes } from 'node:crypto'

import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  type JobLog,
  killTransaction,
  type PayloadRequest,
  type TaskConfig,
} from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'
import type { PayloadJob } from '@/payload-types'

import { PAYMENT_QUEUE } from './names'

const MIN = 60_000

/**
 * Tarefa da fila em `processing` há mais que isso: o processo caiu no meio (queda, tempo-limite
 * da hospedagem). O Payload não a solta sozinho, e a trava por carrinho seguraria as seguintes.
 */
const STUCK_AFTER_MS = 15 * MIN

/**
 * O id da tarefa dentro do job: a fila roda cada tarefa avulsa como um fluxo de 1 passo, com o
 * id `'1'` (`runJobs` do Payload). As tentativas dela são contadas pelo registro (`log`) com
 * esse id.
 */
const SINGLE_TASK_ID = '1'

const STUCK_ERROR = 'A tarefa ficou presa em processamento: o processo caiu no meio'

type OnFailArgs = Parameters<NonNullable<TaskConfig['onFail']>>[0]
type TaskStatus = NonNullable<OnFailArgs['taskStatus']>

/**
 * Solta as tarefas da fila do pagamento presas em `processing` (P-1158), e cada soltura conta
 * como uma tentativa falha (P-1161): sem isso, a tarefa que sempre derruba o processo repetiria
 * sem fim e o aviso final nunca sairia. A tentativa vai ao registro da própria tarefa (`log`),
 * de onde o Payload conta as tentativas: a próxima falha comum conta as solturas também. Na
 * última tentativa, fecha com erro e roda o `onFail` da tarefa (o mesmo aviso da falha comum).
 * As tarefas da fila podem rodar de novo sem estrago (cancelar um Pix já cancelado, reler um
 * pagamento); o aviso ao dono pode sair duas vezes, se a queda foi depois do envio.
 */
export async function releaseStuckJobs(req: PayloadRequest, now = Date.now()): Promise<void> {
  const { docs } = await req.payload.find({
    collection: 'payload-jobs',
    where: {
      and: [
        { queue: { equals: PAYMENT_QUEUE } },
        { processing: { equals: true } },
        { updatedAt: { less_than: new Date(now - STUCK_AFTER_MS).toISOString() } },
      ],
    },
    limit: 50,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  for (const job of docs) {
    try {
      await releaseOne(req, job)
    } catch (error) {
      // A seguinte não espera: esta fica presa e a próxima chamada tenta de novo.
      req.payload.logger.error({
        msg: 'Fila do pagamento: falha ao soltar a tarefa presa',
        jobID: job.id,
        taskSlug: job.taskSlug,
        ...safeErrorFields(error),
      })
    }
  }
}

/**
 * Solta uma tarefa, numa transação do banco própria (fora da de quem chama): a troca de
 * `processing` é atômica e só vale se ela ainda está presa (a que terminou no meio-tempo não
 * volta, e duas solturas ao mesmo tempo contam uma vez). O `onFail` roda antes do commit, como
 * no Payload: se ele falha, nada muda e a próxima chamada tenta de novo.
 */
async function releaseOne(req: PayloadRequest, job: PayloadJob): Promise<void> {
  const { payload } = req
  const task = payload.config.jobs.tasks?.find(({ slug }) => slug === job.taskSlug)
  const tries = (job.log ?? []).filter(
    (entry) => entry.taskSlug === job.taskSlug && entry.taskID === SINGLE_TASK_ID,
  )
  // A tarefa terminou e a queda foi antes de fechar o job: a próxima rodada só o fecha. Já
  // fechada com erro (rodada de novo à mão pelo id, no painel): o aviso final já saiu.
  const complete = tries.some((entry) => entry.state === 'succeeded') || job.hasError === true
  // A regra do Payload (`handleTaskError`): a falha é a última quando as anteriores já somam o
  // número de novas tentativas da tarefa.
  const final = !complete && tries.length >= retriesOf(task)
  const nowISO = new Date().toISOString()

  const txReq = await createLocalReq({}, payload)
  const shouldCommit = await initTransaction(txReq)
  try {
    const released = await payload.db.updateOne({
      collection: 'payload-jobs',
      where: { and: [{ id: { equals: job.id } }, { processing: { equals: true } }] },
      data: complete
        ? { processing: false }
        : {
            processing: false,
            totalTried: { $inc: 1 },
            ...(final ? { hasError: true, error: { name: 'Error', message: STUCK_ERROR } } : {}),
          },
      options: { atomic: true },
      req: txReq,
    })
    if (released && !complete) {
      const entry: JobLog = {
        id: randomBytes(12).toString('hex'),
        taskSlug: job.taskSlug as JobLog['taskSlug'],
        taskID: SINGLE_TASK_ID,
        state: 'failed',
        executedAt: job.updatedAt,
        completedAt: nowISO,
        input: (job.input ?? {}) as JobLog['input'],
        output: {},
        error: { name: 'Error', message: STUCK_ERROR },
      }
      await payload.db.updateJobs({
        id: job.id,
        data: { log: { $push: entry } } as never,
        returning: false,
        req: txReq,
      })
      if (final && task?.onFail) {
        const taskStatus: TaskStatus = {
          complete: false,
          input: job.input as never,
          output: {} as never,
          taskSlug: job.taskSlug as TaskStatus['taskSlug'],
          totalTried: tries.length,
        }
        await task.onFail({
          input: job.input as object,
          job: job as unknown as OnFailArgs['job'],
          req: txReq,
          taskStatus,
        })
      }
    }
    if (shouldCommit) await commitTransaction(txReq)
    if (!released) return
  } catch (error) {
    if (shouldCommit) await killTransaction(txReq)
    throw error
  }

  if (final) {
    payload.logger.error({
      msg: 'Fila do pagamento: tarefa presa em todas as tentativas: fechada com erro',
      jobID: job.id,
      taskSlug: job.taskSlug,
    })
  } else {
    payload.logger.warn({
      msg: 'Fila do pagamento: tarefa presa solta para rodar de novo',
      jobID: job.id,
      taskSlug: job.taskSlug,
    })
  }
}

/** As novas tentativas da tarefa depois da 1ª (sem `retries`, nenhuma; como no Payload). */
function retriesOf(task: TaskConfig | undefined): number {
  const retries = task?.retries
  if (typeof retries === 'number') return retries
  return retries?.attempts ?? 0
}
