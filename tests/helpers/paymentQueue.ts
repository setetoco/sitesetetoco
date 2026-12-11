import { createLocalReq, type Payload } from 'payload'

import type { MercadoPagoGateway } from '@/payments/mercadopago/client'
import { OTHER_PIX_TASK, OWNER_ALERT_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { type OtherPixInput, runOtherPix } from '@/payments/jobs/otherPixTask'

/**
 * Roda, com o MP falso do teste, as tarefas "outros Pix" que a liquidação enfileirou (a fila de
 * verdade usa o cliente real do MP). Cada tarefa sai da fila depois de rodar, como no Payload
 * (`deleteJobOnComplete`). Devolve as entradas rodadas, na ordem.
 */
export async function runOtherPixJobs(
  payload: Payload,
  gateway: () => MercadoPagoGateway,
): Promise<OtherPixInput[]> {
  const ran: OtherPixInput[] = []
  for (;;) {
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: {
        and: [{ taskSlug: { equals: OTHER_PIX_TASK } }, { queue: { equals: PAYMENT_QUEUE } }],
      },
      sort: 'createdAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const job = docs[0]
    if (!job) return ran
    const input = job.input as OtherPixInput
    await payload.delete({ collection: 'payload-jobs', id: job.id, overrideAccess: true })
    await runOtherPix(await createLocalReq({}, payload), gateway(), input)
    ran.push(input)
  }
}

/** As tarefas "outros Pix" na fila, sem rodar. */
export async function queuedOtherPix(payload: Payload): Promise<OtherPixInput[]> {
  const { docs } = await payload.find({
    collection: 'payload-jobs',
    where: { taskSlug: { equals: OTHER_PIX_TASK } },
    sort: 'createdAt',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  return docs.map((job) => job.input as OtherPixInput)
}

/** Esvazia a fila (as tarefas que os testes anteriores do arquivo deixaram). */
export async function clearPaymentJobs(payload: Payload): Promise<void> {
  await payload.delete({
    collection: 'payload-jobs',
    where: { id: { exists: true } },
    overrideAccess: true,
  })
}

/** Os avisos ao dono na fila, sem rodar. */
export async function queuedOwnerAlerts(payload: Payload): Promise<Record<string, unknown>[]> {
  const { docs } = await payload.find({
    collection: 'payload-jobs',
    where: { taskSlug: { equals: OWNER_ALERT_TASK } },
    sort: 'createdAt',
    limit: 100,
    depth: 0,
    overrideAccess: true,
  })
  return docs.map((job) => job.input as Record<string, unknown>)
}
