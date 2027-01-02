import { createLocalReq, type PayloadRequest, type TaskConfig } from 'payload'

import { idOf } from '@/lib/product/stock'
import { firstInWindow } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Transaction } from '@/payload-types'
import { type DisputesClient, mercadoPagoDisputes } from '@/payments/mercadopago/disputes'
import { jobRequest, writeAttempt } from '@/payments/mercadopago/history'
import { inTransaction } from '@/payments/mercadopago/settle'

import { FRAUD_ALERT_TASK } from './names'
import { queueOwnerAlert } from './ownerAlert'
import { logFailure, tryRequest, willRetry } from './tries'

/**
 * O alerta de fraude na fila: o id assinado da notificação e o número do pagamento do corpo (fora
 * da assinatura), os dois com o formato conferido (`noticeOf`).
 */
export type FraudAlertInput = { notification: string; payment?: string | null }

/** A falha que a fila repete: o Mercado Pago não respondeu, ou o banco falhou. */
const NOT_APPLIED = 'Alerta de fraude não aplicado: tentar de novo'

/**
 * O alerta "Alertas de fraude" do Mercado Pago (F1, F6, F7; decisão 1a da lista dos avisos):
 * nada automático muda cobrança, estoque ou situação da tentativa (D-0100). O número do pagamento
 * do corpo não é prova: só vale a referência que a API do Mercado Pago devolve para ele, e a
 * tentativa que tem essa referência. Achada, ela e o pedido dela ganham a marca (o pedido que
 * ainda vai nascer a herda no `approve`) e o dono recebe o e-mail com os links; sem achar, o
 * e-mail com os números, para ele procurar no painel do Mercado Pago. Um 2º alerta do mesmo
 * pagamento não troca a marca nem a liberação do dono (decisão 2), mas manda o e-mail de novo
 * alerta. A marca e o e-mail vão na mesma transação, e o e-mail sai uma vez por alerta: a fila que
 * repete (a tarefa caiu depois de gravar) não manda outro.
 */
export async function runFraudAlert(
  req: PayloadRequest,
  disputes: DisputesClient,
  input: FraudAlertInput,
): Promise<void> {
  try {
    await applyFraudAlert(req, disputes, input)
  } catch (error) {
    if (error instanceof Error && error.message === NOT_APPLIED) throw error
    // A mensagem do banco repete os parâmetros da consulta, e a referência da tentativa é um deles:
    // ao log e à fila vai só o que `safeErrorFields` deixa, com os números do alerta.
    logFailure(req, {
      msg: 'Alerta de fraude: falha ao aplicar',
      notification: input.notification,
      payment: input.payment,
      ...safeErrorFields(error),
    })
    throw new Error(NOT_APPLIED)
  }
}

async function applyFraudAlert(
  req: PayloadRequest,
  disputes: DisputesClient,
  input: FraudAlertInput,
): Promise<void> {
  const numbers = {
    notification: input.notification,
    ...(input.payment ? { payment: input.payment } : {}),
  }
  // A chave do e-mail deste alerta: o número assinado e o do pagamento, como no webhook (F7).
  const once = `alerta-de-fraude:${input.notification}:${input.payment ?? ''}`
  const unlinked = () =>
    inTransaction(req, async () => {
      if (!(await firstInWindow(req, 'paymentAlert', `tarefa:${once}`))) return
      await queueOwnerAlert(req, { kind: 'alerta-de-fraude-sem-pedido', ...numbers })
    })
  if (!input.payment) return unlinked()

  const lookup = await disputes.paymentReference(input.payment)
  if (!lookup.ok && lookup.reason === 'unavailable') throw new Error(NOT_APPLIED)
  const reference = lookup.ok ? lookup.value : null
  if (!reference) return unlinked()

  const { docs } = await req.payload.find({
    collection: 'transactions',
    where: { 'mercadopago.reference': { equals: reference } },
    depth: 0,
    limit: 2,
    pagination: false,
    overrideAccess: true,
    req,
  })
  // A referência nasce única por tentativa; duas com ela (não há caminho conhecido) não decidem
  // sozinhas qual marcar: o dono confere pelo número.
  const found = docs.length === 1 ? docs[0] : undefined
  if (!found) return unlinked()

  const fila = jobRequest(req, 'fila')
  await inTransaction(fila, async () => {
    const at = new Date().toISOString()
    // Troca condicional: só o 1º alerta grava. Espera a liquidação em curso, que trava a linha: a
    // linha devolvida já traz o pedido que ela criou.
    const marked = await writeAttempt(
      fila,
      { and: [{ id: { equals: found.id } }, { fraudAlertAt: { exists: false } }] },
      { fraudAlertAt: at },
    )
    // Já marcada: a marca fica a do 1º alerta; o pedido vem da linha relida.
    const attempt: Transaction =
      (marked as Transaction | null) ??
      (await fila.payload.findByID({
        collection: 'transactions',
        id: found.id,
        depth: 0,
        overrideAccess: true,
        req: fila,
      }))
    const order = idOf(attempt.order)
    if (marked && order !== undefined) {
      await fila.payload.db.updateOne({
        collection: 'orders',
        where: { and: [{ id: { equals: order } }, { fraudAlertAt: { exists: false } }] },
        data: { fraudAlertAt: at },
        options: { atomic: true },
        req: fila,
      })
    }
    if (!(await firstInWindow(fila, 'paymentAlert', `tarefa:${once}`))) return
    await queueOwnerAlert(fila, {
      kind: marked
        ? 'alerta-de-fraude'
        : (await releasedOrder(fila, order))
          ? 'alerta-de-fraude-depois-de-liberar'
          : 'alerta-de-fraude-de-novo',
      ...(order !== undefined ? { order } : {}),
      transaction: found.id,
      ...numbers,
    })
  })
}

/** O dono já liberou o pedido do alerta (`fraudReleasedAt`)? Sem pedido, não. */
async function releasedOrder(req: PayloadRequest, order: number | undefined): Promise<boolean> {
  if (order === undefined) return false
  const { docs } = await req.payload.find({
    collection: 'orders',
    where: { id: { equals: order } },
    select: { fraudReleasedAt: true },
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: true,
    req,
  })
  return !!docs[0]?.fraudReleasedAt
}

/** Tentativas da fila depois da 1ª. */
const FRAUD_ALERT_ATTEMPTS = 5

export const fraudAlertTask = (
  disputes: () => DisputesClient = mercadoPagoDisputes,
): TaskConfig<typeof FRAUD_ALERT_TASK> => ({
  slug: FRAUD_ALERT_TASK,
  label: 'Marcar o pedido do alerta de fraude do Mercado Pago e avisar o dono',
  inputSchema: [
    { name: 'notification', type: 'text', required: true },
    { name: 'payment', type: 'text' },
  ],
  // 5 tentativas, de 1 min em diante, dobrando: cobre o banco ou o MP fora por uma meia hora.
  retries: { attempts: FRAUD_ALERT_ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 } },
  handler: async ({ input, job, req }) => {
    const retried = willRetry(job, FRAUD_ALERT_TASK, FRAUD_ALERT_ATTEMPTS)
    await runFraudAlert(tryRequest(req, { retried }), disputes(), input as FraudAlertInput)
    return { output: {} }
  },
  // A última falha: o alerta não marcou nada. O log avisa, e o e-mail com os números entra na
  // fila, para o dono procurar o pagamento no painel do Mercado Pago. Com um `req` novo, como em
  // `desistenciaCliente`: fora da transação de quem encerra a tarefa presa (stuckJobs.ts).
  onFail: async ({ input, req, taskStatus }) => {
    if ((taskStatus?.totalTried ?? 0) < FRAUD_ALERT_ATTEMPTS) return
    const { notification, payment } = input as FraudAlertInput
    req.payload.logger.error({
      msg: 'ALERTA: alerta de fraude do Mercado Pago não aplicado: conferir o pagamento',
      notification,
      payment,
    })
    await queueOwnerAlert(await createLocalReq({}, req.payload), {
      kind: 'alerta-de-fraude-sem-pedido',
      notification,
      ...(payment ? { payment } : {}),
    })
  },
})
