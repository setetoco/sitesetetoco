import { createLocalReq, type PayloadRequest, type TaskConfig, type Where } from 'payload'
import { z } from 'zod'

import {
  CHARGEBACK_OUTCOMES,
  type ChargebackOutcome,
  INVOICE_EVIDENCE_ABOVE_CENTS,
} from '@/lib/orderIssue'
import { idOf } from '@/lib/product/stock'
import { firstInWindow } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import {
  type ChargebackCase,
  type DisputesClient,
  mercadoPagoDisputes,
  outcomeMismatch,
  outcomeOf,
} from '@/payments/mercadopago/disputes'
import { jobRequest, writeAttempt } from '@/payments/mercadopago/history'
import { applyOrderNotice } from '@/payments/mercadopago/orderNotice'
import { inTransaction, sameReference } from '@/payments/mercadopago/settle'

import { CHARGEBACK_NOTICE_TASK, PAYMENT_QUEUE, READING_CASES } from './names'
import { type OwnerAlertKind, queueOwnerAlert } from './ownerAlert'
import { logFailure, tryRequest, willRetry } from './tries'

/** O aviso "Contestações" na fila: o `ORD…` que veio no corpo (pista, com o formato conferido). */
export type ChargebackNoticeInput = { order: string }

/**
 * O aviso "Contestações" do Mercado Pago (C1, C2): a order do corpo é relida na API e aplicada pelo
 * caminho de sempre (`applyOrderNotice`: `settlePayment`, `applyIssue`, com trava e condição). O
 * corpo nunca é prova: a order lida só vale para a tentativa com a mesma referência. Depois, os
 * casos de contestação da order são lidos na API de contestações (`followCases`). A leitura que
 * falha lança, e a fila tenta de novo. A order que não existe para aqui, com o aviso no log.
 */
export async function runChargebackNotice(
  req: PayloadRequest,
  gateway: MercadoPagoGateway,
  input: ChargebackNoticeInput,
  disputes: () => DisputesClient = mercadoPagoDisputes,
): Promise<void> {
  const fila = jobRequest(req, 'fila')
  fila.context[READING_CASES] = true
  const read = await applyOrderNotice(fila, gateway, input.order)
  switch (read.status) {
    case 'settled':
      return followCases(fila, disputes, read.payment)
    case 'not-found':
      req.payload.logger.warn({
        msg: 'Aviso de contestação do Mercado Pago para order inexistente',
        paymentId: input.order,
      })
      return
    case 'read-failed':
    case 'settle-failed': {
      logFailure(req, {
        msg:
          read.status === 'read-failed'
            ? 'Aviso de contestação: falha ao consultar a order no Mercado Pago'
            : 'Aviso de contestação: falha ao aplicar a order',
        paymentId: input.order,
        ...safeErrorFields(read.error),
      })
      throw new Error('Aviso de contestação não aplicado: tentar de novo')
    }
    default: {
      const unknown: never = read
      void unknown
      throw new Error('Aviso de contestação: leitura desconhecida')
    }
  }
}

/** Um caso de contestação como a tentativa o guarda (`transactions.chargebackCases`). */
const storedCaseSchema = z.object({
  caseId: z.string(),
  /**
   * O prazo das provas (ISO): o do Mercado Pago, ou 7 dias corridos da abertura. Sem o prazo e sem a
   * abertura, nenhum: a loja não inventa data, e o e-mail manda conferir no painel.
   */
  deadline: z.string().nullable(),
  /** O Mercado Pago não deu o prazo: a loja o contou da abertura. */
  deadlineCounted: z.boolean(),
  documentationStatus: z.string().nullable(),
  outcome: z.enum(CHARGEBACK_OUTCOMES),
})
type StoredChargebackCase = z.infer<typeof storedCaseSchema>

/** Sem o prazo na API: o menor prazo publicado, contado da abertura (pesquisa, seção 2; C3). */
const COUNTED_DEADLINE_MS = 7 * 24 * 60 * 60_000

/** O e-mail do caso aberto: com a nota fiscal na lista de provas acima do valor da Proteção ao Vendedor. */
export const openedAlertOf = (amount: number | null | undefined): OwnerAlertKind =>
  typeof amount === 'number' && amount <= INVOICE_EVIDENCE_ABOVE_CENTS
    ? 'contestacao-prazo'
    : 'contestacao-prazo-nota'

const RESULT_ALERT: Record<Exclude<ChargebackOutcome, 'aberta'>, OwnerAlertKind> = {
  ganha: 'contestacao-ganha',
  perdida: 'contestacao-perdida',
}

/**
 * O resultado do pedido: um caso perdido basta; aberto, enquanto algum estiver, ou enquanto um caso
 * que a order lista não foi lido (`unread`); senão, ganho.
 */
function orderOutcomeOf(cases: StoredChargebackCase[], unread: boolean): ChargebackOutcome {
  if (cases.some((c) => c.outcome === 'perdida')) return 'perdida'
  if (unread || cases.some((c) => c.outcome === 'aberta')) return 'aberta'
  return 'ganha'
}

const NOT_READ = 'Contestação: caso não lido: tentar de novo'
const NO_CASE = 'Contestação: sem o caso na order: tentar de novo'
const CHANGED = 'Contestação: os casos mudaram durante a leitura: tentar de novo'

/** O caso como a tentativa o guarda, a partir da leitura e do que já estava guardado. */
function storedOf(
  caseId: string,
  kase: ChargebackCase,
  prev: StoredChargebackCase | undefined,
  caseStatus: string | undefined,
): StoredChargebackCase {
  const opened = Date.parse(kase.openedAt ?? '')
  const counted = Number.isNaN(opened) ? null : new Date(opened + COUNTED_DEADLINE_MS).toISOString()
  const read = outcomeOf(kase, caseStatus)
  const deadline = kase.deadline ?? prev?.deadline ?? counted
  return {
    caseId,
    deadline,
    // Contado: o prazo que a loja calculou, agora ou numa leitura de antes que já o contou.
    deadlineCounted:
      !kase.deadline &&
      deadline !== null &&
      (deadline === prev?.deadline ? prev.deadlineCounted : deadline === counted),
    documentationStatus: kase.documentationStatus,
    // Decidido não volta a aberto: a leitura atrasada de outra rodada não desfaz o resultado.
    outcome: read === 'aberta' && prev && prev.outcome !== 'aberta' ? prev.outcome : read,
  }
}

/** Os casos lidos e os guardados são os mesmos, campo a campo (o Postgres reordena as chaves do JSON). */
const sameCases = (a: StoredChargebackCase[], b: StoredChargebackCase[]): boolean =>
  a.length === b.length &&
  a.every((c, i) => {
    const d = b[i]!
    return (
      c.caseId === d.caseId &&
      c.deadline === d.deadline &&
      c.deadlineCounted === d.deadlineCounted &&
      c.documentationStatus === d.documentationStatus &&
      c.outcome === d.outcome
    )
  })

/**
 * Os casos de contestação da order lida (C2, C3, P-2080): cada um em `GET /v1/chargebacks/{id}`.
 * Guarda na tentativa o número, o prazo, a situação da documentação e o resultado; no pedido, o
 * resultado, que o alerta do topo segue. O dono recebe, uma vez por caso, o prazo e o que juntar, e,
 * no fim, quem ganhou. Só a tentativa paga com pedido avisa: a sem pedido já tem o aviso dela.
 * O caso que a order lista e a API não responde, ou diz não conhecer, é "não sei": o que foi lido
 * fica guardado, o pedido segue em aberto, e a fila tenta de novo; na última vez, o dono recebe o
 * e-mail para conferir o prazo no painel (`onFail`). A contestação sem caso na order, também.
 * A gravação vale só sobre a contagem lida (`chargebackCasesRevision`): outra rodada que gravou
 * antes faz esta tentar de novo, com os casos dela.
 */
async function followCases(
  req: PayloadRequest,
  disputes: () => DisputesClient,
  payment: PaymentResponse,
): Promise<void> {
  const caseIds = payment.chargebacks?.map(({ caseId }) => caseId) ?? []
  const paymentId = String(payment.id)
  // Só itens tortos: segue como caso não lido, não como contestação sem caso.
  if (caseIds.length === 0 && !payment.chargebacksUnread) {
    if (payment.status !== 'charged_back') return
    logFailure(req, { msg: 'Contestação: order contestada sem o caso', paymentId })
    throw new Error(NO_CASE)
  }
  const { docs } = await req.payload.find({
    collection: 'transactions',
    where: {
      and: [
        { 'mercadopago.paymentId': { equals: paymentId } },
        { paymentMethod: { equals: 'mercadopago' } },
      ],
    },
    depth: 0,
    limit: 2,
    pagination: false,
    overrideAccess: true,
    req,
  })
  const tx = docs.length === 1 ? docs[0] : undefined
  if (!tx || !sameReference(tx, payment)) return

  const parsed = z.array(storedCaseSchema).safeParse(tx.chargebackCases ?? [])
  if (!parsed.success) {
    // Só o servidor grava: torto, não há caminho conhecido. Os casos são lidos de novo, como novos.
    req.payload.logger.error({ msg: 'Contestação: casos gravados fora do formato', paymentId })
  }
  const before = parsed.success ? parsed.data : []

  // Não lido: o item torto da order, e o caso novo que a API não respondeu. O caso já guardado
  // que falha numa leitura fica com o que tinha: o resultado dele não volta a aberto.
  const malformed = payment.chargebacksUnread ?? 0
  if (malformed > 0) {
    logFailure(req, {
      msg: 'Contestação: caso fora do formato, ou com dois status, na order',
      paymentId,
      count: malformed,
    })
  }
  let unread = malformed > 0
  let retry = false
  const client = disputes()
  const read: { caseId: string; kase: ChargebackCase }[] = []
  for (const caseId of caseIds) {
    const lookup = await client.chargeback(caseId)
    if (lookup.ok) {
      read.push({ caseId, kase: lookup.value })
      continue
    }
    const stored = before.some((c) => c.caseId === caseId)
    if (!stored) unread = true
    // O caso guardado que a API não responde repete, para não perder o resultado; o que ela deixou
    // de achar fica com o que tinha, sem repetir: o prazo dele já foi mandado ao dono.
    else if (lookup.reason === 'unavailable') retry = true
    const fields = {
      msg:
        lookup.reason === 'not-found'
          ? 'Contestação: caso que o Mercado Pago não achou'
          : 'Contestação: falha ao ler o caso no Mercado Pago',
      paymentId,
      chargebackCase: caseId,
    }
    // O que não repete avisa já, como erro: não haverá a última tentativa para isso.
    if (stored && lookup.reason === 'not-found') req.payload.logger.error(fields)
    else logFailure(req, fields)
  }

  const next = [...before]
  const alerts: { kind: OwnerAlertKind; kase: StoredChargebackCase }[] = []
  const unresolved: string[] = []
  for (const { caseId, kase } of read) {
    const at = next.findIndex((c) => c.caseId === caseId)
    const prev = at >= 0 ? next[at] : undefined
    const caseStatus = payment.chargebacks?.find((c) => c.caseId === caseId)?.status
    // Fica aberto, com erro no log e um e-mail ao dono por caso; o caso já decidido não volta a
    // aberto, e não repete o erro.
    if ((!prev || prev.outcome === 'aberta') && outcomeMismatch(kase, caseStatus)) {
      unresolved.push(caseId)
      req.payload.logger.error({
        msg: 'Contestação: o status do caso na order não confirma o resultado da API',
        paymentId,
        chargebackCase: caseId,
      })
    }
    const stored = storedOf(caseId, kase, prev, caseStatus)
    if (prev) next[at] = stored
    else next.push(stored)
    if (stored.outcome !== 'aberta' && stored.outcome !== prev?.outcome) {
      alerts.push({ kind: RESULT_ALERT[stored.outcome], kase: stored })
    } else if (!prev && stored.outcome === 'aberta' && !unresolved.includes(caseId)) {
      alerts.push({ kind: openedAlertOf(tx.amount), kase: stored })
    }
  }
  const order = tx.status === 'succeeded' ? idOf(tx.order) : undefined
  const outcome = orderOutcomeOf(next, unread)
  const changed = !sameCases(next, before)
  const revision = tx.chargebackCasesRevision ?? null
  const sameRevision: Where =
    revision === null
      ? { chargebackCasesRevision: { exists: false } }
      : { chargebackCasesRevision: { equals: revision } }

  await inTransaction(req, async () => {
    if (changed) {
      const written = await writeAttempt(
        req,
        { and: [{ id: { equals: tx.id } }, sameRevision] },
        { chargebackCases: next, chargebackCasesRevision: (revision ?? 0) + 1 },
      )
      if (!written) throw new Error(CHANGED)
    }
    if (order === undefined) return
    // O pedido segue os casos, também sem caso novo (uma rodada que parou no meio). Sempre gravado,
    // pelo id, mesmo sem mudança (a trava de uma linha, sem hook): uma troca condicional que não
    // casa com a linha gravada pula sem esperar a trava, e a rodada que grava o pedido ao mesmo
    // tempo venceria com um resultado velho.
    await req.payload.db.updateOne({
      collection: 'orders',
      id: order,
      data: { chargebackOutcome: outcome },
      req,
    })
    // Sem gravar a tentativa, a contagem é conferida depois de gravar o pedido: a gravação espera
    // a rodada que também grava o pedido, e a leitura seguinte já vê a contagem dela. Mudou: esta
    // rodada é desfeita e tenta de novo, com os casos da outra.
    if (!changed) {
      const { docs: fresh } = await req.payload.find({
        collection: 'transactions',
        where: { and: [{ id: { equals: tx.id } }, sameRevision] },
        depth: 0,
        limit: 1,
        pagination: false,
        overrideAccess: true,
        req,
      })
      if (fresh.length === 0) throw new Error(CHANGED)
    }
    for (const { kind, kase } of alerts) {
      const opening = kind === 'contestacao-prazo' || kind === 'contestacao-prazo-nota'
      await queueOwnerAlert(req, {
        kind,
        order,
        transaction: tx.id,
        payment: paymentId,
        chargebackCase: kase.caseId,
        ...(opening && kase.deadline ? { deadline: kase.deadline } : {}),
        ...(opening && kase.deadline && kase.deadlineCounted ? { deadlineCounted: true } : {}),
        ...(opening && !kase.deadline ? { deadlineUnknown: true } : {}),
      })
    }
    // Uma vez por caso (a marca fica 30 dias): o dono confere o resultado no painel do Mercado Pago.
    for (const caseId of unresolved) {
      const key = `contestacao-sem-resultado:${paymentId}:${caseId}`
      if (!(await firstInWindow(req, 'paymentAlert', key))) continue
      await queueOwnerAlert(req, {
        kind: 'contestacao-sem-resultado',
        order,
        transaction: tx.id,
        payment: paymentId,
        chargebackCase: caseId,
      })
    }
  })
  if (unread || retry) throw new Error(NOT_READ)
}

/** A contestação em aberto de um pedido mais velho que isso não volta à fila: passou do fim. */
const REREAD_MAX_AGE_MS = 400 * 24 * 60 * 60_000
/** Releituras postas na fila por rodada, no máximo. */
const REREAD_PER_RUN = 50
/** Contestações em aberto olhadas por rodada: as já relidas no dia não contam para as 50. */
const REREAD_SCAN = 1000

/**
 * A releitura diária (D-0118): o pedido pago com a contestação em aberto volta à fila uma vez por
 * dia, para o resultado chegar mesmo se um aviso do Mercado Pago se perder. O Mercado Pago avisa a
 * cada mudança e repete o aviso sem resposta; isto é a rede de baixo. Até 400 dias do pedido: a
 * contestação pode abrir meses depois da compra e levar até 6 meses. A falha de um vai ao log, só
 * com o id, e não para os outros. `now` e `scope`: como na conferência periódica.
 */
export async function queueOpenChargebacks(
  req: PayloadRequest,
  { now = Date.now(), scope }: { now?: number; scope?: Where } = {},
): Promise<number> {
  const open: Where = {
    and: [
      { status: { equals: 'succeeded' } },
      { paymentMethod: { equals: 'mercadopago' } },
      { 'mercadopago.paymentId': { exists: true } },
      { 'order.chargebackOutcome': { equals: 'aberta' } },
      { createdAt: { greater_than: new Date(now - REREAD_MAX_AGE_MS).toISOString() } },
    ],
  }
  const { docs } = await req.payload.find({
    collection: 'transactions',
    where: scope ? { and: [open, scope] } : open,
    sort: 'createdAt',
    depth: 0,
    limit: REREAD_SCAN,
    pagination: false,
    overrideAccess: true,
    req,
  })
  let queued = 0
  for (const tx of docs) {
    if (queued >= REREAD_PER_RUN) break
    const order = tx.mercadopago?.paymentId
    if (!order) continue
    try {
      await inTransaction(req, async () => {
        if (!(await firstInWindow(req, 'chargebackReread', order))) return
        await req.payload.jobs.queue({
          task: CHARGEBACK_NOTICE_TASK,
          input: { order },
          queue: PAYMENT_QUEUE,
          req,
        })
        queued++
      })
    } catch (error) {
      req.payload.logger.error({
        msg: 'Contestação: falha ao pôr na fila a releitura diária',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  return queued
}

/** Tentativas da fila depois da 1ª. */
const CHARGEBACK_NOTICE_ATTEMPTS = 5

export const chargebackNoticeTask = (
  gateway: () => MercadoPagoGateway,
  disputes: () => DisputesClient = mercadoPagoDisputes,
): TaskConfig<typeof CHARGEBACK_NOTICE_TASK> => ({
  slug: CHARGEBACK_NOTICE_TASK,
  label: 'Aplicar o aviso de contestação do Mercado Pago',
  inputSchema: [{ name: 'order', type: 'text', required: true }],
  // Uma de cada vez por order, quase sempre: o Payload 3.97 não garante (toma a chave e o job em
  // instruções separadas), e quem garante é a contagem dos casos (`followCases`). A order sempre
  // em maiúsculas, como a API a devolve (`noticeOf`).
  concurrency: {
    key: ({ input }) => `${CHARGEBACK_NOTICE_TASK}:${(input as ChargebackNoticeInput).order}`,
    exclusive: true,
  },
  // 5 tentativas, de 1 min em diante, dobrando: cobre um MP fora por uma meia hora. Passou disso,
  // o dono recebe o e-mail para conferir o prazo no painel (`onFail`).
  retries: {
    attempts: CHARGEBACK_NOTICE_ATTEMPTS,
    backoff: { type: 'exponential', delay: 60_000 },
  },
  handler: async ({ input, job, req }) => {
    const retried = willRetry(job, CHARGEBACK_NOTICE_TASK, CHARGEBACK_NOTICE_ATTEMPTS)
    await runChargebackNotice(
      tryRequest(req, { retried }),
      gateway(),
      input as ChargebackNoticeInput,
      disputes,
    )
    return { output: {} }
  },
  // A última falha: os casos ficaram sem leitura (ou a order, sem o caso). O log avisa, e o e-mail
  // para conferir o prazo das provas no painel do Mercado Pago entra na fila. Com um `req` novo,
  // como em `desistenciaCliente`: fora da transação de quem encerra a tarefa presa (stuckJobs.ts).
  onFail: async ({ input, req, taskStatus }) => {
    if ((taskStatus?.totalTried ?? 0) < CHARGEBACK_NOTICE_ATTEMPTS) return
    const { order } = input as ChargebackNoticeInput
    req.payload.logger.error({
      msg: 'ALERTA: contestação do Mercado Pago não lida: conferir o prazo no painel',
      paymentId: order,
    })
    // Um e-mail por order: as outras tarefas dela que também falham de vez já estão nele.
    const own = await createLocalReq({}, req.payload)
    await inTransaction(own, async () => {
      if (!(await firstInWindow(own, 'paymentAlert', `contestacao-sem-prazo:${order}`))) return
      await queueOwnerAlert(own, { kind: 'contestacao-sem-prazo', payment: order })
    })
  },
})
