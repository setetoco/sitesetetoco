import {
  commitTransaction,
  type Endpoint,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadHandler,
  type Where,
} from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { numericDateTime } from '@/lib/dateTimeText'
import { parseDbId } from '@/lib/dbId'
import type { FailedAlert } from '@/lib/failedAlert'
import { fromForeignSite } from '@/lib/http/foreignSite'
import { firstInWindow, markedKeys } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { PayloadJob } from '@/payload-types'

import { CUSTOMER_WITHDRAWAL_TASK, OWNER_ALERT_TASK, PAYMENT_QUEUE } from './names'
import {
  alertLinks,
  OWNER_ALERTS,
  type OwnerAlertInput,
  type OwnerAlertKind,
  paymentLine,
} from './ownerAlert'

/**
 * Os avisos por e-mail que a fila tentou até o fim e não saíram, para o topo do painel: é o aviso
 * que não depende de e-mail. A tarefa fica no banco com o erro (`hasError`); o "Já resolvi" do dono
 * só a esconde, com uma marca na tabela dos limites (`alertResolved`).
 */

/** O nome da confirmação à cliente na lista: ela não tem assunto de aviso ao dono (texto do dono). */
const WITHDRAWAL_SUBJECT = 'Confirmação da desistência à cliente'

type Job = Pick<PayloadJob, 'id' | 'input' | 'taskSlug' | 'createdAt' | 'error'>

/** A tarefa de e-mail que falhou de vez, menos a que o dono cancelou. */
const FAILED: Where = {
  and: [
    { queue: { equals: PAYMENT_QUEUE } },
    { hasError: { equals: true } },
    { taskSlug: { in: [OWNER_ALERT_TASK, CUSTOMER_WITHDRAWAL_TASK] } },
  ],
}
const wasCancelled = ({ error }: Job): boolean =>
  typeof error === 'object' && error !== null && 'cancelled' in error && error.cancelled === true

/** O que a tarefa leva. Gravado só pela loja; pode faltar campo se outra versão dela o gravou. */
function inputOf({ input }: Job): Partial<OwnerAlertInput> {
  return typeof input === 'object' && input !== null && !Array.isArray(input) ? input : {}
}

/** A confirmação à cliente, ou o aviso ao dono de que ela não chegou: para ele, o mesmo assunto. */
const isConfirmation = (job: Job): boolean =>
  job.taskSlug === CUSTOMER_WITHDRAWAL_TASK || inputOf(job).kind === 'desistencia-sem-email'

/** A chave do aviso. As 2 tarefas da confirmação de um pedido são uma linha e um "Já resolvi" só. */
function keyOf(job: Job): string {
  const { order } = inputOf(job)
  return isConfirmation(job) && order !== undefined ? `desistencia:${order}` : `tarefa:${job.id}`
}

function subjectOf(job: Job): string {
  if (isConfirmation(job)) return WITHDRAWAL_SUBJECT
  const kind = String(inputOf(job).kind)
  // O tipo que saiu da lista de avisos numa versão nova aparece pelo nome dele.
  const known = Object.hasOwn(OWNER_ALERTS, kind) ? (kind as OwnerAlertKind) : null
  const subject = known ? OWNER_ALERTS[known].subject : kind
  return subject.charAt(0).toUpperCase() + subject.slice(1)
}

/** O código de cada pedido citado. Sem conseguir ler: os links saem só com o número. */
async function orderCodes(payload: Payload, jobs: Job[]): Promise<Map<number, string>> {
  const ids = jobs.flatMap((job) => inputOf(job).order ?? [])
  if (ids.length === 0) return new Map()
  try {
    const { docs } = await payload.find({
      collection: 'orders',
      where: { id: { in: ids } },
      select: { code: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    return new Map(docs.flatMap(({ id, code }) => (code ? [[id, code] as const] : [])))
  } catch (error) {
    payload.logger.error({
      msg: 'Painel: falha ao ler o código dos pedidos dos avisos que não saíram',
      ...safeErrorFields(error),
    })
    return new Map()
  }
}

export type FailedAlertsResult = { ok: true; alerts: FailedAlert[] } | { ok: false }

/**
 * Os avisos que não saíram e o dono ainda não resolveu, do mais novo ao mais antigo. Sem conseguir
 * ler: `ok: false` e o log. O painel inteiro não cai por isto, mas diz que não leu: "nenhum" esconderia
 * um aviso de dinheiro.
 */
export async function failedAlerts(payload: Payload): Promise<FailedAlertsResult> {
  try {
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: FAILED,
      // Sem o registro das tentativas (`log`), que é grande.
      select: { input: true, taskSlug: true, createdAt: true, error: true },
      sort: ['createdAt', 'id'],
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    // Uma por chave: a mais antiga, que tem a data do que aconteceu.
    const byKey = new Map<string, Job>()
    for (const job of docs) {
      const key = keyOf(job)
      if (!wasCancelled(job) && !byKey.has(key)) byKey.set(key, job)
    }
    const resolved = await markedKeys(payload, 'alertResolved', [...byKey.keys()])
    const open = [...byKey].filter(([key]) => !resolved.has(key)).map(([, job]) => job)
    const codes = await orderCodes(payload, open)
    const alerts = open.reverse().map((job) => {
      const input = inputOf(job)
      const code = input.order === undefined ? null : (codes.get(input.order) ?? null)
      return {
        id: job.id,
        subject: subjectOf(job),
        when: numericDateTime(job.createdAt),
        links: alertLinks(payload, input, code),
        payment: input.payment ? paymentLine(input.payment) : null,
      }
    })
    return { ok: true, alerts }
  } catch (error) {
    payload.logger.error({
      msg: 'Painel: falha ao ler os avisos por e-mail que não saíram',
      ...safeErrorFields(error),
    })
    return { ok: false }
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * O "Já resolvi" de um aviso que não saiu: só o admin, só de dentro da loja, e só numa tarefa de
 * e-mail que falhou de vez. Grava a marca; a tarefa e o erro ficam como estão. Repetir responde
 * igual.
 */
const resolveAlert: PayloadHandler = async (req) => {
  if (!isAdmin({ req })) return json({ error: 'Sem permissão.' }, 403)
  // Muda dado só com o cookie do painel: uma página de fora não esconde um aviso do dono (D-0052).
  if (fromForeignSite(req.payload, req)) return json({ error: 'Sem permissão.' }, 403)
  const id = parseDbId(req.routeParams?.id)
  if (id === null) return json({ error: 'Não encontrado.' }, 404)
  const { docs } = await req.payload.find({
    collection: 'payload-jobs',
    where: { and: [{ id: { equals: id } }, FAILED] },
    select: { input: true, taskSlug: true, createdAt: true, error: true },
    limit: 1,
    depth: 0,
    pagination: false,
    overrideAccess: true,
  })
  const job = docs[0]
  if (!job || wasCancelled(job)) return json({ error: 'Não encontrado.' }, 404)
  const shouldCommit = await initTransaction(req)
  try {
    await firstInWindow(req, 'alertResolved', keyOf(job))
    if (shouldCommit) await commitTransaction(req)
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
  return json({ ok: true })
}

/** `POST /api/avisos-por-email/:id/resolvido`. */
export const failedAlertEndpoints: Endpoint[] = [
  { path: '/avisos-por-email/:id/resolvido', method: 'post', handler: resolveAlert },
]
