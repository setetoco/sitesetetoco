import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { commitTransaction, createLocalReq, initTransaction, killTransaction } from 'payload'
import type { Payload, PayloadRequest, Where } from 'payload'

import { orderRefOf, parseOrderRef } from '@/lib/order/ref'
import type { WithdrawalReason } from '@/lib/order/withdrawalReasons'
import { CUSTOMER_WITHDRAWAL_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { queueOwnerAlert } from '@/payments/jobs/ownerAlert'
import { markPaymentWork } from '@/payments/jobs/queued'
import type { Order } from '@/payload-types'

/**
 * A desistência da compra pela loja (P-1185, parte 5 do checkout, passo 9; Decreto 7.962, art. 5º):
 * o pedido inteiro, com o motivo opcional (decisão 3). Só no servidor.
 */

/**
 * A mesma regra do botão (`orderSituation(...).canWithdraw`, decisão 1) escrita como condição do
 * banco: sem desistência, sem marca de problema interno nem de pagamento (estorno, contestação),
 * sem alerta de fraude que o dono não liberou, e o status pago, concluído ou ainda sem status.
 * Conferida ao gravar, na mesma instrução: um estorno gravado antes (mesmo no mesmo instante,
 * porque o Postgres confere de novo a linha depois da trava) barra a desistência. O teste compara as duas regras em toda combinação.
 */
const WITHDRAWABLE: Where[] = [
  { withdrawalRequestedAt: { exists: false } },
  { or: [{ stockIssue: { exists: false } }, { stockIssue: { equals: '' } }] },
  { paymentIssue: { exists: false } },
  // O alerta de fraude ainda não liberado pelo dono (`fraudHeld`, D-0115).
  { or: [{ fraudAlertAt: { exists: false } }, { fraudReleasedAt: { exists: true } }] },
  { or: [{ status: { in: ['processing', 'completed'] } }, { status: { exists: false } }] },
]

export type WithdrawalResult =
  /** Gravada agora (`first`) ou já estava: a mesma confirmação, com a data e a hora do servidor. */
  | { status: 'done'; ref: string; at: string; first: boolean }
  /** Endereço torto, pedido que não existe ou de outra conta: o mesmo 404. */
  | { status: 'notFound' }
  /** O pedido existe, mas a situação não deixa (estorno, contestação, problema interno, cancelado). */
  | { status: 'refused' }

/**
 * Quanto a desistência espera a linha do pedido, se outra gravação a segura (um estorno chegando, o
 * dono salvando o pedido). Passou: o erro sobe, a rota responde 503 "tente de novo", e repetir é
 * seguro.
 */
const ORDER_LOCK_WAIT_MS = 3_000

/**
 * Muda o prazo de cada consulta, só dentro da transação do `req`. Não o `lock_timeout`: ele recomeça
 * a cada um que prende a linha na nossa frente.
 */
async function setWaitLimit(req: PayloadRequest, value: number | 'default'): Promise<void> {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  if (!session) throw new Error('Desistência sem transação do banco')
  await session.db.execute(sql.raw(`set local statement_timeout to ${value}`))
}

type Written = Pick<Order, 'id' | 'code' | 'withdrawalRequestedAt'>

/**
 * Grava a desistência do pedido da conta, só se a situação deixa (gravação condicional: dois
 * cliques ao mesmo tempo gravam uma só, e repetir devolve a mesma confirmação). Na mesma transação
 * vão a marca, a data e a hora do servidor, o motivo, o aviso ao dono e o e-mail de confirmação à
 * cliente, os dois pela fila (com novas tentativas; a fila leva só o número do pedido). Se a fila
 * falha, nada é gravado e o erro sobe. O estoque não volta sozinho (o dono ajusta, passo 3).
 * Devolve também o `req`: quem responde à tela adianta a fila depois da resposta.
 */
export async function requestWithdrawal(
  payload: Payload,
  userId: number,
  ref: string,
  reason?: WithdrawalReason,
): Promise<{ result: WithdrawalResult; req: PayloadRequest }> {
  const req = await createLocalReq({}, payload)
  const parsed = parseOrderRef(ref)
  if (!parsed) return { result: { status: 'notFound' }, req }
  const mine: Where[] = [
    { customer: { equals: userId } },
    ...('code' in parsed
      ? [{ code: { equals: parsed.code } }]
      : // Como na tela: pedido com código só pelo código.
        [{ id: { equals: parsed.id } }, { code: { exists: false } }]),
  ]

  const now = new Date().toISOString()
  const shouldCommit = await initTransaction(req)
  let written: Written | null
  try {
    await setWaitLimit(req, ORDER_LOCK_WAIT_MS)
    written = (await payload.db.updateOne({
      collection: 'orders',
      where: { and: [...mine, ...WITHDRAWABLE] },
      // O `updatedAt` também: a lista do painel ordenada por "atualizado" mostra o pedido.
      data: {
        withdrawalRequestedAt: now,
        withdrawalReason: reason ?? null,
        updatedAt: now,
      },
      options: { atomic: true },
      req,
    })) as Written | null
    await setWaitLimit(req, 'default')
    if (written) {
      await queueOwnerAlert(req, { kind: 'desistencia', order: written.id })
      await payload.jobs.queue({
        task: CUSTOMER_WITHDRAWAL_TASK,
        queue: PAYMENT_QUEUE,
        input: { order: written.id },
        req,
      })
      markPaymentWork(req)
    }
    if (shouldCommit) await commitTransaction(req)
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
  if (written?.withdrawalRequestedAt) {
    const at = written.withdrawalRequestedAt
    return { result: { status: 'done', ref: orderRefOf(written), at, first: true }, req }
  }

  // Nada gravado: o pedido não é da conta, já tem a desistência ou a situação não deixa.
  const {
    docs: [order],
  } = await payload.find({
    collection: 'orders',
    overrideAccess: true,
    depth: 0,
    limit: 1,
    pagination: false,
    where: { and: mine },
    select: { code: true, withdrawalRequestedAt: true },
  })
  if (!order) return { result: { status: 'notFound' }, req }
  // A desistência já gravada vale sempre, também depois de um estorno: é a prova da cliente.
  if (order.withdrawalRequestedAt) {
    const at = order.withdrawalRequestedAt
    return { result: { status: 'done', ref: orderRefOf(order), at, first: false }, req }
  }
  return { result: { status: 'refused' }, req }
}
