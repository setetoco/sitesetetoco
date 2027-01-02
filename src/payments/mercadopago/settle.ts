import { randomBytes } from 'node:crypto'

import {
  commitTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
  type Where,
} from 'payload'

import { linesSubtotal } from '@/collections/Carts/cartSubtotal'
import { lockCart } from '@/collections/Carts/lockCart'
import { itemKey, unitsByItem } from '@/lib/cart/itemUnits'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { PAYMENT, PIX_EXPIRY_MARGIN_MS } from '@/lib/payment'
import {
  ATTEMPT_ISSUES,
  type AttemptIssue,
  DISPUTE_DETAILS,
  DOUBLE_PAYMENT,
  PAYMENT_ISSUES,
  type PaymentIssue,
  REFUNDED_DETAIL,
  STOCK_ISSUE,
  isMoneyIssue,
} from '@/lib/orderIssue'
import { idOf } from '@/lib/product/stock'
import { firstInWindow } from '@/lib/rateLimit'
import { isStoreLive } from '@/lib/startup/readyToServe'
import { countLateCardRefusal } from '@/lib/rateLimit/cardRefusals'
import { failedFields, safeErrorFields } from '@/lib/safeErrorFields'
import { incStock, revalidateStock, type StockCollection } from '@/lib/stock/stockWrite'
import type { Cart, Transaction } from '@/payload-types'
import {
  CHARGEBACK_NOTICE_TASK,
  OTHER_PIX_TASK,
  PAYMENT_QUEUE,
  READING_CASES,
} from '@/payments/jobs/names'
import { markPaymentWork } from '@/payments/jobs/queued'
import {
  type OwnerAlertInput,
  type OwnerAlertKind,
  queueOwnerAlert,
} from '@/payments/jobs/ownerAlert'

import type { PaymentResponse } from './client'
import { openTransaction, recordOrderMark, type TransactionWrite, writeAttempt } from './history'

export type SettleResult =
  /** Pago agora, com o pedido criado aqui. */
  | 'order-created'
  /**
   * Nada novo a gravar: outra leitura já aplicou este pagamento. No aprovado, quer dizer "a
   * tentativa tem pedido", e quem chama conta com isso (`approvedWithoutOrder`). No recusado, no
   * vencido, no estornado e no contestado, só que a mesma leitura já estava gravada.
   */
  | 'already-settled'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'ignored'
  /** Pedido pago que o MP estornou ou contestou depois: marcado (D-0038). */
  | 'issue-marked'
  /** Tentativa sem pedido que o MP leu estornada ou contestada: fechada (P-1505). */
  | 'refunded'

/**
 * Aplica um pagamento do MP (lido da API, nunca do corpo da notificação) à
 * transação dele. Estornado, estornado em parte ou contestado: marca o pedido ou fecha a
 * tentativa sem pedido (`applyIssue`); aprovado: liquida e cria o pedido; recusado/vencido:
 * fecha a transação; o resto (pendente, em análise): nada.
 */
export async function settlePayment(
  req: PayloadRequest,
  payment: PaymentResponse,
): Promise<SettleResult> {
  const { payload } = req
  const paymentId = String(payment.id)
  const docs = await findByPaymentId(req, paymentId)
  if (docs.length > 1) {
    payload.logger.error({ msg: 'paymentId duplicado em mais de uma transação', paymentId })
    return 'ignored'
  }
  const found = docs.length > 0 ? docs[0] : await recoverByReference(req, payment)
  // Aprovado que não vira pedido, já marcado e avisado, ou devolvido que sozinho não resolve a
  // tentativa (`recoverByReference`).
  if (found === ALREADY_MARKED || found === ONE_OF_MANY) return 'ignored'
  const transaction = found
  if (!transaction) {
    // Sem tentativa livre: nenhuma transação com a referência dele, ou a que existe já é
    // de outro pagamento. Aprovado assim é dinheiro recebido sem pedido: vai como erro. Só o
    // id do pagamento: a referência abre o estado e a confirmação da compra, fica fora do
    // log. No dev pode ser só ruído: ele e os testes usam a mesma conta de teste do MP, e
    // com o túnel ligado o dev recebe o webhook de pagamentos criados pelos testes. Na
    // produção a conta é só da loja.
    if (payment.status === 'approved') {
      payload.logger.error({ msg: APPROVED_WITHOUT_ORDER, paymentId })
      // Sem tentativa, nada a marcar: o aviso junta pelo id do pagamento, um por pagamento
      // (P-1159), também com avisos do MP repetidos ou ao mesmo tempo. A contagem e o aviso numa
      // transação: se o aviso não entra na fila, os dois são desfeitos, o erro sobe e o MP
      // reenvia. Só com a loja no ar (decisão do dono, 17/12/2026): fora dela, a conta de teste
      // do MP é dividida com os testes, e o aviso seria falso; fica o alerta no log acima.
      if (!isStoreLive(process.env)) return 'ignored'
      await inTransaction(req, async () => {
        if (await firstInWindow(req, 'paymentAlert', `aprovado-sem-pedido:${paymentId}`)) {
          await queueOwnerAlert(req, { kind: 'aprovado-sem-pedido', payment: paymentId })
        }
      })
    } else {
      payload.logger.warn({
        msg: 'Pagamento do Mercado Pago sem tentativa livre: ignorado',
        paymentId,
      })
    }
    return 'ignored'
  }
  if (!sameReference(transaction, payment)) {
    payload.logger.error({
      msg: 'Pagamento do MP aponta para outra transação',
      paymentId,
      transactionID: transaction.id,
    })
    return 'ignored'
  }

  const issue = paymentIssueOf(payment)
  // Achada agora pela referência, com o id: o detalhe já foi gravado por `recoverByReference`.
  const recovered = !docs[0] && !!transaction.mercadopago?.paymentId
  if (issue) return applyIssue(req, transaction, payment, issue, { recovered })
  if (payment.status === 'approved') return approve(req, transaction, payment)
  const closedAs = closedStatus(payment)
  if (!closedAs) {
    await recordPixCode(req, transaction, payment)
    return 'ignored'
  }
  const closed = await updatePending(
    req,
    transaction.id,
    { status: closedAs, mercadopago: { statusDetail: payment.status_detail } },
    payment.status,
  )
  // A recusa tardia do cartão (o desafio do 3DS, a análise ou a contingência que acabam
  // recusados) chega por aqui, depois do pedido, sem o IP dele. Conta no teto da conta da
  // tentativa, uma vez só (só quem fechou a tentativa conta; P-1187).
  const customer = idOf(transaction.customer)
  if (
    closed &&
    !!docs[0] &&
    lateCardRefusal(transaction, payment) &&
    typeof customer === 'number'
  ) {
    await countLateCardRefusal(payload, customer)
  }
  return closed ? closedAs : 'already-settled'
}

/** Paga, ou sendo liquidada agora. */
const SETTLED: ReadonlySet<Transaction['status']> = new Set(['succeeded', 'processing'])

/**
 * O código do Pix criado sem ele chegou (P-1106): a leitura pendente, já com o código, de uma
 * tentativa gravada como "sendo gerado" (`in_process`). Grava o detalhe novo com o evento do
 * histórico (a métrica "tempo até o código"), numa troca que só vale uma vez, e o log diz em
 * quantos segundos, só com o id. Depois disso, a tentativa nunca mais conta como "sendo gerado"
 * (`pixAwaitingCode`): uma leitura `in_process` dela é análise, que pode virar pago.
 */
async function recordPixCode(
  req: PayloadRequest,
  transaction: Transaction,
  payment: PaymentResponse,
): Promise<void> {
  const pix = (payment.payment_method_id ?? transaction.mercadopago?.paymentMethodId) === 'pix'
  if (
    payment.status !== 'pending' ||
    payment.awaiting_code ||
    !pix ||
    transaction.status !== 'pending' ||
    transaction.mercadopago?.statusDetail !== GENERATING_DETAIL
  ) {
    return
  }
  const written = await writeAttempt(
    req,
    {
      and: [
        { id: { equals: transaction.id } },
        { status: { equals: 'pending' } },
        { 'mercadopago.statusDetail': { equals: GENERATING_DETAIL } },
      ],
    },
    { mercadopago: { statusDetail: payment.status_detail } },
    payment.status,
  )
  if (written) {
    req.payload.logger.info({
      msg: 'Código Pix chegou',
      transactionID: transaction.id,
      seconds: Math.round((Date.now() - Date.parse(transaction.createdAt)) / 1000),
    })
  }
}

/** O detalhe gravado do Pix criado sem código (a resposta da criação, P-1106). */
const GENERATING_DETAIL = 'in_process'

/**
 * Fim por tempo, não recusa do banco: o desafio do 3DS que a cliente não concluiu e a order do
 * cartão encerrada por tempo (`fromOrder`).
 */
const TIMED_OUT = new Set(['3ds_challenge_expired', 'expired'])

/**
 * O MP recusou depois um cartão que a resposta da criação deixou pendente (o desafio do 3DS,
 * `pending_challenge`; a análise ou a contingência, `in_process`): a tentativa achada pelo id
 * gravado (quem chama confere) guarda o detalhe dessa resposta, e ele não é o desta recusa. A
 * recusa que veio na própria resposta da criação (ou no 402) o pagamento já contou: a tentativa
 * que ela fechou não está mais pendente; a que um aviso fechou antes da resposta ser gravada não
 * tem detalhe gravado (e é achada pela referência). O Pix, o cancelado e o fim por tempo não contam.
 */
function lateCardRefusal(transaction: Transaction, payment: PaymentResponse): boolean {
  const stored = transaction.mercadopago?.statusDetail
  const method = payment.payment_method_id ?? transaction.mercadopago?.paymentMethodId
  return (
    payment.status === 'rejected' &&
    method !== 'pix' &&
    transaction.mercadopago?.paymentMethodId !== 'pix' &&
    !!stored &&
    stored !== payment.status_detail &&
    !TIMED_OUT.has(payment.status_detail ?? '')
  )
}

/** A marca que o pagamento lido pede no pedido: estornado, estornado em parte ou contestado. */
function paymentIssueOf(payment: PaymentResponse): PaymentIssue | undefined {
  if (payment.status === 'refunded') return PAYMENT_ISSUES.refunded
  if (payment.status === 'charged_back') return PAYMENT_ISSUES.chargedBack
  if (payment.status === 'approved' && payment.partially_refunded) {
    return PAYMENT_ISSUES.partiallyRefunded
  }
  return undefined
}

/**
 * O detalhe a gravar de uma leitura do MP. No reembolso inteiro, sempre o mesmo: é por ele que a
 * tela e o painel sabem que o dinheiro voltou (`moneyOnHold`). Sem o detalhe: na contestação, "em
 * andamento" (o 1º estado dela: a leitura seguinte, com o detalhe, não vira novidade); no resto, o
 * status.
 */
export const detailOf = (
  payment: Pick<PaymentResponse, 'status' | 'status_detail'>,
): string | undefined => {
  const { status, status_detail: detail } = payment
  if (status === 'refunded') return REFUNDED_DETAIL
  if (status === 'charged_back') return detail ?? 'in_process'
  // Aprovado nunca com um detalhe que diga que o dinheiro saiu da loja (`isReleasedMoney`).
  const givenBack = detail === REFUNDED_DETAIL || DISPUTE_DETAILS.includes(detail ?? '')
  return status === 'approved' && givenBack ? status : (detail ?? status)
}

/** O status do MP na última leitura gravada no histórico da tentativa; sem nenhuma, `undefined`. */
export async function lastRead(
  req: PayloadRequest,
  transactionID: number,
): Promise<string | undefined> {
  const { docs } = await req.payload.find({
    collection: 'paymentEvents',
    where: { and: [{ transaction: { equals: transactionID } }, { mpStatus: { exists: true } }] },
    sort: ['-createdAt', '-id'],
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  })
  return docs[0]?.mpStatus ?? undefined
}

/** A última leitura gravada dizia que o dinheiro saiu da loja: reembolso inteiro ou contestação. */
async function wasGivenBack(req: PayloadRequest, transactionID: number): Promise<boolean> {
  const status = await lastRead(req, transactionID)
  return status === 'refunded' || status === 'charged_back'
}

/** Sem marca de dinheiro: nenhuma, ou só a "análise longa" ou o "cartão parado" (P-1160). */
export const withoutMoneyIssue: Where = {
  or: [
    { paymentIssue: { exists: false } },
    { paymentIssue: { in: [ATTEMPT_ISSUES.longReview, ATTEMPT_ISSUES.cardStuck] } },
  ],
}

/** O aviso ao dono de cada marca de dinheiro sem pedido, pelo pagamento que a causa. */
export const moneyAlertOf = (
  issue: Transaction['paymentIssue'],
  payment: PaymentResponse,
): OwnerAlertKind =>
  issue === ATTEMPT_ISSUES.amountMismatch ? mismatchAlertOf(payment) : 'aprovado-sem-pedido'

/** O aviso ao dono de cada marca do pedido. */
const ISSUE_ALERT: Record<PaymentIssue, OwnerAlertKind> = {
  [PAYMENT_ISSUES.refunded]: 'estornado',
  [PAYMENT_ISSUES.partiallyRefunded]: 'estorno-parcial',
  [PAYMENT_ISSUES.chargedBack]: 'contestado',
}

/**
 * Qual marca vence no pedido (C4): estornado, depois contestado, depois estorno parcial. A mais
 * fraca nunca troca a mais forte; o dinheiro todo devolvido é o fim.
 */
const ISSUE_RANK: Record<PaymentIssue, number> = {
  [PAYMENT_ISSUES.refunded]: 3,
  [PAYMENT_ISSUES.chargedBack]: 2,
  [PAYMENT_ISSUES.partiallyRefunded]: 1,
}
const isPaymentIssue = (value: unknown): value is PaymentIssue =>
  typeof value === 'string' && Object.hasOwn(ISSUE_RANK, value)

/** Alerta de dinheiro: o pedido pago foi estornado ou contestado no MP (só ids, nunca o cliente). */
const ISSUE_ON_ORDER =
  'ALERTA: pagamento com problema no Mercado Pago (estorno ou contestação): conferir o pedido'
/** Alerta de dinheiro: estorno ou contestação de um pagamento que não tem pedido aqui. */
export const ISSUE_WITHOUT_ORDER =
  'ALERTA: pagamento estornado ou contestado sem pedido no Mercado Pago: conferir'

/**
 * O MP estornou (tudo ou parte) ou contestou o pagamento (D-0038, P-1122, P-1505):
 * - tentativa paga, com pedido: grava a marca no pedido (`paymentIssue`) e o detalhe na tentativa, com o
 *   evento do histórico, numa transação do banco; o alerta vai ao log. O estoque não volta sozinho: o dono
 *   decide (etapa 15).
 * - tentativa pendente estornada ou contestada: fecha como `refunded` (o carrinho não fica preso em
 *   "estamos conferindo"). Só a contestação alerta.
 * - tentativa fechada sem pedido: o status fica.
 * - aprovada com estorno parcial, pendente ou fechada, sem pedido: nunca vira um pedido cheio; o
 *   status fica, e ela ganha a marca "aprovado sem pedido", que barra a cobrança nova do carrinho.
 * Sem pedido, o detalhe novo é gravado e o alerta vai ao log uma vez só (a tela consulta a
 * cada 5 s, e o Mercado Pago é lido no máximo a cada 10 s), ou quando a tentativa acabou de ser
 * achada pela referência (`recovered`); e, fora a pendente que fecha, a resposta é sempre `ignored`
 * (o aprovado sem pedido segue barrando nova cobrança). Gravação por troca condicional: a mesma
 * leitura de novo, ou dois avisos ao mesmo tempo, não gravam nem avisam 2 vezes
 * (`already-settled`). A tentativa pendente que virou paga no meio (outra liquidação ganhou) é
 * relida e marcada; a que está `processing` (liquidação em curso) lança: o webhook responde 500 e o
 * MP reenvia.
 */
async function applyIssue(
  req: PayloadRequest,
  transaction: Transaction,
  payment: PaymentResponse,
  issue: PaymentIssue,
  { recovered = false, reread = false }: { recovered?: boolean; reread?: boolean } = {},
): Promise<SettleResult> {
  const { payload } = req
  if (transaction.status === 'processing') {
    throw new Error('Tentativa em liquidação: o estorno ou a contestação é aplicado no reenvio')
  }
  const detail = detailOf(payment)
  // A leitura sem o detalhe (ausente ou `null`) não traz novidade se a última já deu esse status: não
  // troca o detalhe gravado, nem avisa o dono de novo.
  const blank = payment.status_detail == null
  const repeated = blank && (await lastRead(req, transaction.id)) === payment.status
  const storedDetail = transaction.mercadopago?.statusDetail
  const asRead = storedDetail ? { equals: storedDetail } : { exists: false }
  // Só se o detalhe gravado é outro: a mesma leitura não grava de novo.
  const newDetail: Where = {
    and: [
      { id: { equals: transaction.id } },
      {
        or: [
          { 'mercadopago.statusDetail': { not_equals: detail } },
          { 'mercadopago.statusDetail': { exists: false } },
        ],
      },
      // Sem o detalhe, só se ninguém gravou outro depois da leitura da tentativa: o do outro vale.
      ...(blank ? [{ 'mercadopago.statusDetail': asRead }] : []),
    ],
  }
  // A pendente estornada ou contestada fecha: aberta, prenderia o carrinho.
  const closes = transaction.status === 'pending' && issue !== PAYMENT_ISSUES.partiallyRefunded
  const stillPending: Where = {
    and: [{ id: { equals: transaction.id } }, { status: { equals: 'pending' } }],
  }
  // Só a paga tem pedido (D-0100).
  const orderID = transaction.status === 'succeeded' ? idOf(transaction.order) : undefined
  if (orderID === undefined) {
    const alerts = !closes || issue === PAYMENT_ISSUES.chargedBack
    // Aprovada já com estorno parcial: o resto do dinheiro segue sem pedido, e a marca barra a
    // cobrança nova. O aviso ao dono é o deste estorno, um só.
    const marks =
      issue === PAYMENT_ISSUES.partiallyRefunded && !isMoneyIssue(transaction.paymentIssue)
    // A já marcada que tinha sido devolvida ou contestada volta aprovada, menos a parte estornada: o
    // dinheiro está outra vez sem pedido, e o aviso é o dele.
    const back =
      issue === PAYMENT_ISSUES.partiallyRefunded &&
      isMoneyIssue(transaction.paymentIssue) &&
      (await wasGivenBack(req, transaction.id))
    const alert: OwnerAlertInput = {
      kind: back ? moneyAlertOf(transaction.paymentIssue, payment) : 'estorno-sem-pedido',
      transaction: transaction.id,
      payment: String(payment.id),
    }
    // A tentativa a gravar, ou nada. Fechar depende só do status: a achada pela referência já chega
    // com o detalhe novo (`recoverByReference` o grava junto com o id), e a condição do detalhe a
    // deixaria pendente para sempre; fechada, a mesma leitura de novo não acha mais `pending`.
    // Marcar, pelo mesmo motivo, depende da falta da marca.
    const target: Where | null = closes
      ? stillPending
      : marks
        ? {
            and: [
              { id: { equals: transaction.id } },
              { status: { equals: transaction.status } },
              withoutMoneyIssue,
            ],
          }
        : repeated
          ? null
          : newDetail
    // O detalhe novo e o aviso ao dono juntos: se o aviso não entra na fila, nada é gravado, o
    // erro sobe e o MP reenvia (gravado sem o aviso, o reenvio não avisaria mais).
    const written = await inTransaction(req, async () => {
      if (!target) return null
      const row = await writeAttempt(
        req,
        target,
        {
          ...(closes ? { status: 'refunded' as const } : {}),
          ...(marks ? { paymentIssue: ATTEMPT_ISSUES.approvedWithoutOrder } : {}),
          mercadopago: { statusDetail: detail },
        },
        payment.status,
      )
      if (row && alerts) await queueOwnerAlert(req, alert)
      return row
    })
    if (!written) {
      const fresh = reread
        ? undefined
        : await payload.findByID({ collection: 'transactions', id: transaction.id, depth: 0, req })
      // Virou paga (ou passou a `processing`) no meio, ou outra leitura trocou o detalhe antes desta,
      // que veio sem ele: vale o estado de agora.
      const changed =
        fresh?.status !== transaction.status ||
        (blank && !repeated && fresh.mercadopago?.statusDetail !== storedDetail)
      if (fresh && changed) {
        return applyIssue(req, fresh, payment, issue, { reread: true })
      }
    }
    if ((written || recovered) && alerts) {
      payload.logger.error({
        msg: ISSUE_WITHOUT_ORDER,
        transactionID: transaction.id,
        paymentId: String(payment.id),
      })
      // Achada agora pela referência: o detalhe já tinha sido gravado (`recoverByReference`), e
      // o aviso vai aqui, fora da gravação (a falha só vai ao log).
      if (!written) await queueOwnerAlert(req, alert)
    }
    // Fora a que fecha, nunca `already-settled`: quem chama o leria como "tem pedido" e o aprovado
    // estornado em parte deixaria cobrar o carrinho de novo (`approvedWithoutOrder`).
    if (!closes) return 'ignored'
    return written ? 'refunded' : 'already-settled'
  }

  const shouldCommit = await openTransaction(req)
  try {
    // A troca condicional na tentativa serializa os avisos simultâneos: o 2º espera o 1º e não
    // acha mais o detalhe velho.
    // A leitura do MP mais velha que a que gravou o detalhe não grava (C4): a data da última mudança
    // da order vai junto, na mesma troca condicional. Sem a data, vale o detalhe, como sempre.
    const readAt = isoDate(payment.date_last_updated)
    const notOlder: Where[] = readAt
      ? [
          {
            or: [
              { 'mercadopago.issueReadAt': { exists: false } },
              { 'mercadopago.issueReadAt': { less_than_equal: readAt } },
            ],
          },
        ]
      : []
    const written = repeated
      ? null
      : await writeAttempt(
          req,
          notOlder.length > 0 ? { and: [newDetail, ...notOlder] } : newDetail,
          { mercadopago: { statusDetail: detail, ...(readAt ? { issueReadAt: readAt } : {}) } },
          payment.status,
        )
    const order = (await payload.db.findOne({
      collection: 'orders',
      where: { id: { equals: orderID } },
      req,
    })) as { paymentIssue?: string | null } | null
    const current = order?.paymentIssue
    // A marca mais forte fica (C4). Depois do estorno total, a leitura mais fraca é velha (o
    // dinheiro todo já voltou): não grava nem avisa. Depois da contestação, o estorno parcial é
    // novidade: o detalhe fica gravado e o dono é avisado dele, com a marca de contestado mantida.
    if (isPaymentIssue(current) && ISSUE_RANK[current] > ISSUE_RANK[issue]) {
      if (current === PAYMENT_ISSUES.refunded || !written) {
        if (shouldCommit) await killTransaction(req)
        return 'already-settled'
      }
      await queueOwnerAlert(req, {
        kind: ISSUE_ALERT[issue],
        order: orderID,
        transaction: transaction.id,
        payment: String(payment.id),
      })
      if (shouldCommit) await commitTransaction(req)
      payload.logger.error({ msg: ISSUE_ON_ORDER, transactionID: transaction.id, orderID, issue })
      return 'issue-marked'
    }
    // Sem novidade (detalhe novo, ou a tentativa achada agora pela referência), a marca que o pedido
    // já tem fica: a mesma leitura de novo não troca a marca nem avisa.
    const marks = current !== issue && (!!written || recovered || !current)
    if (marks) {
      // Só sobre uma marca mais fraca: a leitura do pedido acima é sem trava, e outra leitura pode
      // ter gravado uma mais forte no meio. Aí esta desiste: a mais forte, gravada, já vence.
      const stronger = (Object.keys(ISSUE_RANK) as PaymentIssue[]).filter(
        (other) => ISSUE_RANK[other] >= ISSUE_RANK[issue],
      )
      const marked = await payload.db.updateOne({
        collection: 'orders',
        where: {
          and: [
            { id: { equals: orderID } },
            {
              or: [{ paymentIssue: { exists: false } }, { paymentIssue: { not_in: stronger } }],
            },
          ],
        },
        data: { paymentIssue: issue },
        options: { atomic: true },
        req,
      })
      if (!marked) {
        if (shouldCommit) await killTransaction(req)
        return 'already-settled'
      }
      // A troca de uma marca por outra fica no histórico da tentativa (C4); a 1ª já está no evento
      // do detalhe que a trouxe.
      if (current) await recordOrderMark(req, written ?? transaction, payment.status)
    }
    // O aviso ao dono entra com a marca, na mesma transação: uma vez por marca nova ou detalhe
    // novo da mesma marca. A contestação avisa só com a marca nova: o andamento dela (prazo,
    // resultado) vem dos casos, que a fila lê na API de contestações (C2), e ela entra na fila com
    // a mesma gravação, venha a leitura de onde vier. Dentro da própria tarefa, não entra de novo.
    const chargedBack = issue === PAYMENT_ISSUES.chargedBack
    if (chargedBack ? marks : written || marks) {
      await queueOwnerAlert(req, {
        kind: ISSUE_ALERT[issue],
        order: orderID,
        transaction: transaction.id,
        payment: String(payment.id),
      })
    }
    if (chargedBack && (written || marks) && !req.context?.[READING_CASES]) {
      await req.payload.jobs.queue({
        task: CHARGEBACK_NOTICE_TASK,
        input: { order: String(payment.id) },
        queue: PAYMENT_QUEUE,
        req,
      })
      markPaymentWork(req)
    }
    if (shouldCommit) await commitTransaction(req)
    if (!written && !marks) return 'already-settled'
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
  payload.logger.error({ msg: ISSUE_ON_ORDER, transactionID: transaction.id, orderID, issue })
  return 'issue-marked'
}

/**
 * O pagamento do MP é o desta transação: a `external_reference` dele é a referência da
 * tentativa. Sem isso nada do pagamento vale para ela (nem liquidar, nem cancelar).
 */
export const sameReference = (
  transaction: Transaction,
  payment: Pick<PaymentResponse, 'external_reference'>,
): boolean =>
  !!payment.external_reference && payment.external_reference === transaction.mercadopago?.reference

/**
 * Status da transação para um pagamento que o MP fechou sem cobrar (recusado,
 * cancelado ou Pix vencido); `undefined` se ele não fechou.
 */
export function closedStatus(
  payment: Pick<PaymentResponse, 'status' | 'status_detail'>,
): 'failed' | 'cancelled' | 'expired' | undefined {
  if (payment.status === 'rejected') return 'failed'
  if (payment.status === 'cancelled')
    return payment.status_detail === 'expired' ? 'expired' : 'cancelled'
  return undefined
}

/** A folga depois da validade do Pix (`src/lib/payment.ts`: a tela do Pagamento usa a mesma). */
export { PIX_EXPIRY_MARGIN_MS }

/**
 * Pix vencido há mais que a folga: ninguém o paga mais, mas o MP ainda o mantém
 * `pending` (só o fecha sozinho até 30 dias depois). Sem data, com data ilegível ou
 * perto do vencimento → não conta como vencido (vale a regra do válido).
 */
export const pixExpired = (
  payment: Pick<PaymentResponse, 'date_of_expiration'>,
  now = Date.now(),
): boolean =>
  !!payment.date_of_expiration &&
  Date.parse(payment.date_of_expiration) + PIX_EXPIRY_MARGIN_MS <= now

/**
 * O Pix criado sem código (P-1106) passou da validade, com a folga: pela validade da leitura,
 * ou, sem ela, pela da criação da tentativa (`PAYMENT.pixExpirationMinutes`, a que o corpo da
 * order pede). Daí em diante ninguém o paga, mesmo que o código chegue.
 */
export const generatingPixExpired = (
  tx: Pick<Transaction, 'createdAt'>,
  payment: Pick<PaymentResponse, 'date_of_expiration'>,
  now = Date.now(),
): boolean =>
  payment.date_of_expiration
    ? pixExpired(payment, now)
    : Date.parse(tx.createdAt) + PAYMENT.pixExpirationMinutes * 60_000 + PIX_EXPIRY_MARGIN_MS <= now

/**
 * Tentativa sem notícia (sem o id do pagamento gravado): até esse tempo depois de criada, o
 * pagamento dela pode ainda estar chegando ao MP (a busca não o acharia) e o webhook dela
 * ainda deve chegar. Vale só para a tentativa sem id: com o id gravado, a loja lê o pagamento
 * por ele, na hora. A busca achou uma order nova em até 13 s (5 medições na conta de teste,
 * 05/12/2026); não há medida de produção, e os 2 min dão folga. Vale no novo pagamento
 * (`settlePreviousAttempts`) e na consulta do estado da compra (`src/lib/checkout/status.ts`).
 */
export const PREVIOUS_ATTEMPT_GRACE_MS = 120_000

/**
 * O motivo gravado na tentativa fechada porque a busca no MP ainda voltou vazia depois da
 * espera (`mercadopago.statusDetail`): nunca uma recusa (decisão do dono, 07/12/2026: é
 * suposição). A tela o mostra como `sem_cobranca`; o painel e o log, como ele é.
 */
export const NOT_FOUND_IN_MP = 'nao_encontrado_no_mp'

/**
 * O alerta da tentativa fechada porque a busca pela referência voltou vazia depois da
 * espera: se a busca do MP um dia demorar mais que a espera, pode ter cobrado (decisão do
 * dono, 05/12/2026). Um texto só nos dois caminhos (`via` diz qual), só com o id da
 * transação: nada do pagador nem do cartão, e nunca a referência.
 */
const EMPTY_SEARCH_CLOSED =
  'Tentativa anterior fechada sem cobrança: a busca no Mercado Pago voltou vazia'

/**
 * Fecha como não cobrada a tentativa sem resposta cujo pagamento a busca no MP ainda não
 * achou depois da espera (`PREVIOUS_ATTEMPT_GRACE_MS`), com o motivo próprio
 * (`NOT_FOUND_IN_MP`, nunca uma recusa) e o alerta. Numa troca só: ainda `pending` e ainda sem
 * o id do pagamento (o webhook que chegou no meio vale mais). Devolve se fechou.
 */
export async function closeNotFound(
  req: PayloadRequest,
  id: number,
  via: 'novo pagamento' | 'estado da compra' | 'conferência periódica',
): Promise<boolean> {
  const closed = await writeAttempt(
    req,
    {
      and: [
        { id: { equals: id } },
        { status: { equals: 'pending' } },
        { 'mercadopago.paymentId': { exists: false } },
      ],
    },
    { status: 'failed', mercadopago: { statusDetail: NOT_FOUND_IN_MP } },
  )
  if (closed) req.payload.logger.error({ msg: EMPTY_SEARCH_CLOSED, transactionID: id, via })
  return !!closed
}

/**
 * Grava na transação só se ela ainda estiver `pending`, numa única troca
 * atômica: se o webhook ou outra tentativa a pegou antes, não grava (false).
 * Só as colunas passadas mudam; o resto da linha fica como está. Gravou: o evento do
 * histórico vai junto (`writeAttempt`), com o status do MP que a mudou (`mpStatus`).
 */
export async function updatePending(
  req: PayloadRequest,
  id: number,
  data: TransactionWrite,
  mpStatus?: string,
): Promise<boolean> {
  const updated = await writeAttempt(
    req,
    { and: [{ id: { equals: id } }, { status: { equals: 'pending' } }] },
    data,
    mpStatus,
  )
  return !!updated
}

/** Transações com esse `paymentId` (mais de uma é erro de dados). */
async function findByPaymentId(req: PayloadRequest, paymentId: string): Promise<Transaction[]> {
  const { docs } = await req.payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 2,
    pagination: false,
    where: { 'mercadopago.paymentId': { equals: paymentId } },
    req,
  })
  return docs
}

/**
 * O valor do pagamento que a loja não conseguiu ler (`amountOf`, em orderMapping.ts: um formato
 * novo do MP). Não bate, como o valor diferente, mas o dono ouve outra coisa: pode ser uma venda
 * certa, e reembolsar sem conferir a desfaria.
 */
const unreadableAmount = (payment: PaymentResponse): boolean =>
  typeof payment.transaction_amount !== 'number' || !Number.isFinite(payment.transaction_amount)

/** O MP cobrou exatamente o valor da transação, em reais. */
export function amountMatches(transaction: Transaction, payment: PaymentResponse): boolean {
  if (unreadableAmount(payment)) return false
  const paidCents = Math.round(payment.transaction_amount! * 100)
  return paidCents === transaction.amount && payment.currency_id === 'BRL'
}

/** O aviso ao dono do aprovado que não bate com a tentativa: o valor diferente ou o que não se leu. */
const mismatchAlertOf = (payment: PaymentResponse): OwnerAlertKind =>
  unreadableAmount(payment) ? 'valor-ilegivel' : 'valor-diferente'

const mismatchFoundBySearch = (payment: PaymentResponse): string =>
  unreadableAmount(payment)
    ? 'Pagamento do MP com valor que a loja não conseguiu ler: paymentId não gravado'
    : 'Pagamento do MP com valor diferente da transação: paymentId não gravado'

/** O aprovado não vira o pedido da tentativa da referência, e ela já foi marcada e avisada. */
const ALREADY_MARKED = Symbol('já marcada')
/**
 * Reembolsado ou contestado, numa tentativa com dinheiro sem pedido e sem o id gravado: pode haver outro
 * pagamento da mesma compra ainda com a loja. Quem tem o Mercado Pago à mão lê todos e conclui
 * (`confirmHeldRefund`, `settleByReference`).
 */
const ONE_OF_MANY = Symbol('um de vários')

/**
 * O initiatePayment criou o pagamento no MP mas não recebeu a resposta (rede,
 * tempo esgotado): a transação ficou `pending` sem `paymentId`. Acha pela
 * referência da tentativa (`external_reference`) e, se o valor bate, grava o id
 * (com o meio de pagamento e o detalhe do status) para o resto do fluxo. Na que já tem dinheiro sem
 * pedido, só o aprovado inteiro que ainda vira o pedido.
 */
async function recoverByReference(
  req: PayloadRequest,
  payment: PaymentResponse,
): Promise<Transaction | typeof ALREADY_MARKED | typeof ONE_OF_MANY | undefined> {
  const { payload } = req
  const reference = payment.external_reference
  if (!reference) return undefined // `equals: undefined` acharia transações sem referência
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [
        { 'mercadopago.reference': { equals: reference } },
        { paymentMethod: { equals: 'mercadopago' } },
        { 'mercadopago.paymentId': { exists: false } },
      ],
    },
    req,
  })
  const transaction = docs[0]
  if (!transaction) return undefined
  if (!amountMatches(transaction, payment)) {
    // Já marcada, só o estorno parcial, que não libera nada.
    const issue = paymentIssueOf(payment)
    if (issue && isMoneyIssue(transaction.paymentIssue)) {
      return issue === PAYMENT_ISSUES.partiallyRefunded ? transaction : ONE_OF_MANY
    }
    // Aprovado: dinheiro recebido sem pedido. A marca e o aviso ao dono uma vez só (a tela
    // consulta a cada 5 s, e a leitura da tentativa sem id, no máximo a cada 10 s, acha o mesmo
    // pagamento).
    if (payment.status !== 'approved') {
      payload.logger.error({
        msg: mismatchFoundBySearch(payment),
        paymentId: String(payment.id),
        transactionID: transaction.id,
      })
      return undefined
    }
    const marked = await markAttempt(
      req,
      transaction,
      payment,
      ATTEMPT_ISSUES.amountMismatch,
      mismatchAlertOf(payment),
    )
    if (marked) {
      payload.logger.error({
        msg: mismatchFoundBySearch(payment),
        paymentId: String(payment.id),
        transactionID: transaction.id,
      })
    }
    return ALREADY_MARKED
  }
  // Com dinheiro sem pedido de outro pagamento desta referência (o de valor diferente), só entra o
  // aprovado inteiro que ainda vira o pedido. Com o id ou o detalhe de qualquer outro, a loja deixaria
  // de ler o primeiro (`paymentsOf`) e de avisar dele. Na própria gravação: vale também a marca que
  // outro aviso pôs depois da leitura acima.
  const approvedWhole = payment.status === 'approved' && !payment.partially_refunded
  const noOtherMoney: Where = {
    or: [withoutMoneyIssue, ...(approvedWhole ? [{ status: { in: ['pending', 'failed'] } }] : [])],
  }
  // Grava só o id, o meio de pagamento e o detalhe do status, e só se ninguém gravou o
  // id antes: regravar a linha inteira desfaria o que o initiatePayment ou outro webhook
  // gravou nela. O detalhe vai junto com o id: se a liquidação falhar logo depois, o
  // estado da compra não mostra um cartão aprovado como "em análise".
  const paymentId = String(payment.id)
  const mercadopago = {
    paymentId,
    paymentMethodId: payment.payment_method_id,
    statusDetail: payment.status_detail,
  }
  // A tentativa fechada porque o MP não tinha nada dela (`NOT_FOUND_IN_MP`; a busca dele
  // atrasou mais que a espera, o risco aceito em 05/12/2026): o pagamento apareceu. Numa troca
  // só, que vê também o fechamento feito depois da leitura acima: ainda pode cobrar (em
  // análise ou aprovado) → volta a `pending` (a tela mostra o estado real, nunca uma recusa);
  // já fechado no MP → o status dele (recusado, cancelado, vencido). O alerta deixa à vista.
  const reopens = !NOT_CHARGING.has(payment.status ?? '')
  const lateStatus = reopens ? ('pending' as const) : (closedStatus(payment) ?? 'failed')
  const late = await writeAttempt(
    req,
    {
      and: [
        { id: { equals: transaction.id } },
        { 'mercadopago.paymentId': { exists: false } },
        { status: { equals: 'failed' } },
        { 'mercadopago.statusDetail': { equals: NOT_FOUND_IN_MP } },
        noOtherMoney,
      ],
    },
    { mercadopago, status: lateStatus },
    payment.status,
  )
  // Como a linha ficou: o que outro gravou depois da leitura acima vale.
  const asWritten = ({ status, order, paymentIssue }: Transaction): Transaction => ({
    ...transaction,
    status,
    order,
    paymentIssue,
    mercadopago: { ...transaction.mercadopago, ...mercadopago },
  })
  if (late) {
    payload.logger.error({
      msg: 'Pagamento apareceu no Mercado Pago depois de a tentativa ser fechada sem cobrança',
      transactionID: transaction.id,
      paymentId,
    })
    return asWritten(late)
  }
  const recovered = await writeAttempt(
    req,
    {
      and: [
        { id: { equals: transaction.id } },
        { 'mercadopago.paymentId': { exists: false } },
        noOtherMoney,
      ],
    },
    { mercadopago },
    payment.status,
  )
  if (recovered) return asWritten(recovered)
  // O initiatePayment gravou o id nesse meio-tempo (lê de novo por ele), ou `noOtherMoney` barrou.
  const saved = await findByPaymentId(req, paymentId)
  if (saved.length > 0) return saved.length === 1 ? saved[0] : undefined
  // Aprovado que não vira pedido, numa tentativa cujo outro pagamento já tinha voltado inteiro: há de
  // novo dinheiro sem pedido, e o detalhe da aprovação volta a barrar também o QR (`moneyOnHold`).
  // Com o outro contestado, não: as 2 leituras trocariam o detalhe e avisariam a cada conferência.
  if (
    approvedWhole &&
    transaction.paymentIssue === ATTEMPT_ISSUES.amountMismatch &&
    transaction.mercadopago?.statusDetail === REFUNDED_DETAIL &&
    (await markAttempt(
      req,
      transaction,
      payment,
      ATTEMPT_ISSUES.amountMismatch,
      mismatchAlertOf(payment),
    ))
  ) {
    payload.logger.error({
      msg: APPROVED_WITHOUT_ORDER,
      paymentId,
      transactionID: transaction.id,
    })
    return ALREADY_MARKED
  }
  return undefined
}

/** A data do MP em ISO, ou `undefined` se não for uma data. */
function isoDate(value: unknown): string | undefined {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

/** Número inteiro positivo, ou `undefined`. */
const wholeNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined

/** Alerta de dinheiro: aprovado no MP, sem pedido aqui. */
export const APPROVED_WITHOUT_ORDER = 'Pagamento aprovado sem pedido: conferir e reembolsar'

/** O log da criação do pedido que falhou e foi desfeita: a etapa e a causa (`reportOrderFailure`). */
const ORDER_NOT_CREATED = 'Pagamento aprovado: falha ao criar o pedido'

/**
 * Quanto depois da aprovação a criação do pedido que ainda falha vira aviso ao dono (escolha
 * dele). O texto do aviso diz o número (`OWNER_ALERTS['pedido-nao-criado']`).
 */
const ORDER_ALERT_AFTER_MS = 30 * 60_000

/** Onde a criação do pedido parou. */
type OrderStage = 'tomada' | 'carrinho' | 'estoque' | 'pedido' | 'fechamento' | 'aviso' | 'commit'

/** A tentativa que o `approve` toma para virar pedido: aberta, ou recusada que o MP aprovou depois. */
const CLAIMABLE: Transaction['status'][] = ['pending', 'failed']

/** Fechada sem pedido e que o `approve` não toma: aprovada depois, é dinheiro sem pedido. */
const CLOSED_UNPAID: ReadonlySet<Transaction['status']> = new Set([
  'cancelled',
  'expired',
  'refunded',
])

/**
 * Liquida um pagamento aprovado numa transação do banco: trava a transação
 * (`pending` ou `failed` sem pedido → `processing`, atômico: o 2º webhook não
 * passa; `failed` é a tentativa fechada pela reconciliação que o MP aprovou
 * depois), compra o carrinho (`settleCart`: o carrinho inteiro vira comprado e o que entrou
 * depois da foto da tentativa vai para um carrinho novo, D-0049), baixa o estoque item a item
 * sem nunca ficar negativo, cria o pedido e fecha a transação. Faltou estoque: desfaz as
 * baixas daquele pedido e ele nasce com `STOCK_ISSUE`. Carrinho já comprado (outro pagamento
 * dele virou pedido antes): não mexe em carrinho nem em estoque, e o pedido nasce com
 * `DOUBLE_PAYMENT` (o cliente pagou; o reembolso é manual até a etapa 15).
 */
async function approve(
  req: PayloadRequest,
  transaction: Transaction,
  payment: PaymentResponse,
): Promise<SettleResult> {
  const { payload } = req
  if (!amountMatches(transaction, payment)) {
    // A marca, o alerta e o aviso ao dono uma vez só (a tela consulta a cada 5 s, e o Mercado
    // Pago é lido no máximo a cada 10 s).
    if (
      await markAttempt(
        req,
        transaction,
        payment,
        ATTEMPT_ISSUES.amountMismatch,
        mismatchAlertOf(payment),
      )
    ) {
      payload.logger.error({
        msg: unreadableAmount(payment)
          ? 'Pagamento aprovado com valor que a loja não conseguiu ler: pedido não criado'
          : 'Pagamento aprovado com valor diferente da transação: pedido não criado',
        paymentId: String(payment.id),
        transactionID: transaction.id,
      })
    }
    return 'ignored'
  }

  // Só as colunas passadas: o que outro gravou na transação (initiatePayment) fica. Com o
  // evento do histórico, na transação da liquidação: se ele falha, a liquidação é desfeita.
  const setTransaction = (data: TransactionWrite) =>
    writeAttempt(req, { id: { equals: transaction.id } }, data, payment.status)
  // A Orders não tem `date_approved`: vale a última mudança da order lida como aprovada. Sem
  // ela, fica vazia (nunca a hora da liquidação, que pode ser horas depois, se o aviso se
  // perdeu): a hora em que a loja liquidou está no evento do histórico.
  // O total pago da order (com juros, se houver; P-1125), em centavos.
  const paidCents =
    payment.total_paid_amount === undefined
      ? undefined
      : Math.round(payment.total_paid_amount * 100)
  // Data e parcelas vêm do MP e vão a colunas de data e de número: fora do formato, o banco
  // recusaria a gravação e a liquidação seria desfeita a cada aviso, com o dinheiro já recebido.
  // Ficam vazias, com um aviso no log; o pedido nasce.
  const approvedAt = isoDate(payment.date_last_updated)
  const installments = wholeNumber(payment.installments)
  const offFormat = [
    ...(payment.date_last_updated && !approvedAt ? ['approvedAt'] : []),
    ...(payment.installments && !installments ? ['installments'] : []),
  ]
  const approval = {
    ...(approvedAt ? { approvedAt } : {}),
    ...(installments ? { installments } : {}),
    ...(paidCents === undefined ? {} : { paidAmount: paidCents }),
  }
  // Os alertas da liquidação (dinheiro, e o caso que não devia existir) saem depois do commit
  // (`logSettled`), só com ids e valores: uma liquidação desfeita não manda reembolsar um pedido
  // que não existe. Os avisos da sobra do carrinho saem na hora. Com transação de quem chama
  // (nenhum chamador de produção hoje), saem antes do commit dela.
  const afterCommit: (() => void)[] = []
  const logSettled = () => {
    for (const log of afterCommit) log()
  }
  if (offFormat.length > 0) {
    afterCommit.push(() =>
      payload.logger.warn({
        msg: 'Aprovação do Mercado Pago com campo fora do formato: gravada sem ele',
        transactionID: transaction.id,
        paymentId: String(payment.id),
        fields: offFormat,
      }),
    )
  }
  // Juros que a loja não pagou ou arredondamento do MP: o pedido vale (o MP aprovou), e a loja
  // confere. O aviso ao dono por e-mail (escolha do dono, 17/12/2026) entra na fila dentro da
  // transação da liquidação, junto com o pedido (`queuePaidAlert`); o log, depois do commit.
  const paidDiffers = paidCents !== undefined && paidCents !== transaction.amount
  const queuePaidAlert = async (order: number) => {
    if (!paidDiffers) return
    await queueOwnerAlert(req, {
      kind: 'total-pago-diferente',
      order,
      transaction: transaction.id,
      payment: String(payment.id),
      amount: transaction.amount ?? undefined,
      paid: paidCents,
    })
  }
  if (paidDiffers) {
    afterCommit.push(() =>
      payload.logger.error({
        msg: 'Total pago no Mercado Pago diferente do valor da tentativa: conferir',
        transactionID: transaction.id,
        paymentId: String(payment.id),
        paidCents,
        amountCents: transaction.amount,
      }),
    )
  }

  // A etapa da criação do pedido, para o log da falha. `null`: a falha não é da criação (a
  // tentativa não foi tomada, ou o pedido já está gravado).
  let stage: OrderStage | null = 'tomada'
  const shouldCommit = await openTransaction(req)
  try {
    const claimed = await payload.db.updateOne({
      collection: 'transactions',
      where: {
        and: [
          { id: { equals: transaction.id } },
          { status: { in: CLAIMABLE } },
          { order: { exists: false } },
        ],
      },
      data: { status: 'processing' },
      options: { atomic: true },
      req,
    })
    if (!claimed) {
      stage = null
      if (shouldCommit) await commitTransaction(req)
      // Já paga (webhook repetido, outra liquidação) é o normal. Fechada (cancelada,
      // vencida ou estornada) e aprovada no MP é dinheiro recebido sem pedido: o erro, só com os
      // ids. Também a não paga com o "Pedido" preenchido (um dado antigo): só a paga tem pedido.
      // A releitura decide também se a loja pode cobrar de novo (`approvedWithoutOrder`): falhando,
      // vale a leitura de antes (um webhook repetido nunca vira 500 por ela).
      const reread = await payload
        // Com o `req`: dentro da transação de quem chama, ela vê o que ele acabou de gravar.
        .findByID({
          collection: 'transactions',
          id: transaction.id,
          depth: 0,
          disableErrors: true,
          req,
        })
        .catch((error: unknown) => {
          payload.logger.warn({
            msg: 'Liquidação: falha ao reler a tentativa já tomada',
            transactionID: transaction.id,
            ...safeErrorFields(error),
          })
          return null
        })
      const now = reread ?? transaction
      if (CLOSED_UNPAID.has(now.status) || (!SETTLED.has(now.status) && now.order)) {
        // A marca na tentativa (a tela mostra "confirmando", P-1129), o alerta e o aviso ao
        // dono uma vez só: o mesmo aviso do MP de novo não repete.
        const marked = await markAttempt(
          req,
          now,
          payment,
          ATTEMPT_ISSUES.approvedWithoutOrder,
          'aprovado-sem-pedido',
        )
        if (marked) {
          payload.logger.error({
            msg: APPROVED_WITHOUT_ORDER,
            paymentId: String(payment.id),
            transactionID: transaction.id,
          })
        }
        // Sem pedido: `ignored` (nunca `already-settled`, que quer dizer "tem pedido"), e quem
        // chama recusa com "estamos conferindo, não pague de novo" (`approvedWithoutOrder`).
        return 'ignored'
      }
      // Só a leitura de antes, ainda aberta: outro a tomou, e não se sabe se com pedido.
      return SETTLED.has(now.status) ? 'already-settled' : 'ignored'
    }
    // O alerta de fraude que chegou antes da aprovação (`runFraudAlert`) vai para o pedido, da
    // linha travada: o alerta gravado depois da tomada espera o commit e acha o pedido.
    const fraudAlertAt = (claimed as Transaction).fraudAlertAt ?? undefined
    // Pedido já criado para esta transação (uma gravação antiga a devolveu a `pending`):
    // não cria outro, só corrige a transação.
    stage = 'pedido'
    const { docs: existing } = await payload.find({
      collection: 'orders',
      depth: 0,
      limit: 1,
      pagination: false,
      where: { transactions: { equals: transaction.id } },
      req,
    })
    if (existing[0]) {
      if (fraudAlertAt) {
        await payload.db.updateOne({
          collection: 'orders',
          where: { and: [{ id: { equals: existing[0].id } }, { fraudAlertAt: { exists: false } }] },
          data: { fraudAlertAt },
          options: { atomic: true },
          req,
        })
      }
      stage = 'fechamento'
      await setTransaction({ order: existing[0].id, status: 'succeeded', mercadopago: approval })
      stage = 'aviso'
      await queuePaidAlert(existing[0].id)
      stage = 'commit'
      if (shouldCommit) await commitTransaction(req)
      stage = null
      logSettled()
      return 'already-settled'
    }

    const items = (transaction.items ?? []).map((i) => ({
      product: idOf(i.product),
      variant: idOf(i.variant),
      quantity: i.quantity,
      title: i.title,
      variantTitle: i.variantTitle,
      unitPrice: i.unitPrice,
    }))
    // Carrinho da linha travada, não da leitura de antes (defesa: se alguém trocar o
    // carrinho da transação nesse meio-tempo, o UPDATE em READ COMMITTED devolve a versão
    // já gravada).
    const cartID = idOf((claimed as Transaction).cart)
    if (cartID === undefined) {
      afterCommit.push(() =>
        payload.logger.warn({
          msg: 'Tentativa paga sem carrinho: sem conferência de pagamento em dobro nem dos outros Pix',
          transactionID: transaction.id,
        }),
      )
    }
    stage = 'carrinho'
    const doublePayment = cartID !== undefined && (await settleCart(req, cartID, items))
    stage = 'estoque'
    const shortage = doublePayment ? null : await takeStock(req, items)
    const outOfStock = shortage !== null
    const issue = doublePayment ? DOUBLE_PAYMENT : outOfStock ? STOCK_ISSUE : undefined

    stage = 'pedido'
    const order = await payload.create({
      collection: 'orders',
      data: {
        amount: transaction.amount,
        currency: transaction.currency,
        ...(transaction.customer
          ? { customer: idOf(transaction.customer) }
          : { customerEmail: transaction.customerEmail }),
        // Nome e preço da compra vêm da transação, não do produto de agora.
        items,
        // Endereço, frete e contato que o cliente informou no checkout.
        delivery: transaction.delivery,
        shipping: transaction.shipping,
        contact: transaction.contact,
        status: 'processing',
        transactions: [transaction.id],
        ...(issue ? { stockIssue: issue } : {}),
        ...(fraudAlertAt ? { fraudAlertAt } : {}),
      },
      req,
    })
    stage = 'fechamento'
    await setTransaction({
      order: order.id,
      status: 'succeeded',
      mercadopago: { statusDetail: payment.status_detail, ...approval },
    })
    stage = 'aviso'
    if (items.length === 0) {
      // Não há caminho conhecido até aqui (a tentativa nasce do carrinho conferido).
      afterCommit.push(() =>
        payload.logger.error({
          msg: 'Pedido pago sem itens na tentativa: conferir',
          orderID: order.id,
          transactionID: transaction.id,
        }),
      )
    }
    // O pagamento em dobro não enfileira: a compra que vale já enfileirou a do carrinho (e a
    // fila, ao achar o dobro, não começa outra varredura).
    if (cartID !== undefined && !doublePayment) await queueOtherPix(req, cartID, transaction.id)
    if (doublePayment) {
      // O estorno (manual até a etapa 15) precisa dos 2 pagamentos do MP e dos 2 pedidos. A
      // referência da tentativa fica fora: ela abre o estado e a confirmação da compra.
      // A busca só enriquece o alerta: se ela falhar, o alerta sai sem a 1ª compra e o pedido
      // pago fica (o `catch` de fora desfaria a liquidação inteira).
      const first =
        cartID === undefined
          ? undefined
          : await firstPurchase(payload, cartID, transaction.id).catch((error: unknown) => {
              payload.logger.warn({
                msg: 'Cobrança dupla: falha ao buscar a 1ª compra do carrinho',
                transactionID: transaction.id,
                ...safeErrorFields(error),
              })
              return undefined
            })
      afterCommit.push(() =>
        payload.logger.error({
          msg: 'Possível cobrança dupla: reembolsar',
          orderID: order.id,
          paymentId: String(payment.id),
          transactionID: transaction.id,
          firstOrderID: first?.order,
          firstPaymentId: first?.paymentId,
        }),
      )
      await queueOwnerAlert(req, {
        kind: 'pagamento-em-dobro',
        order: order.id,
        transaction: transaction.id,
        cart: cartID,
        payment: String(payment.id),
      })
    } else if (shortage) {
      // Alerta de dinheiro: nível erro, texto fixo (P-1139). Com a causa e a linha do pedido que
      // faltou (`Shortage`, só ids e números): nada foi baixado, nem dos outros itens.
      afterCommit.push(() =>
        payload.logger.error({
          msg: 'Pedido pago sem estoque: reembolsar',
          orderID: order.id,
          transactionID: transaction.id,
          ...shortage,
        }),
      )
      await queueOwnerAlert(req, {
        kind: 'sem-estoque',
        order: order.id,
        transaction: transaction.id,
        payment: String(payment.id),
      })
    }
    await queuePaidAlert(order.id)
    stage = 'commit'
    if (shouldCommit) await commitTransaction(req)
    stage = null
    logSettled()
    // A vitrine e o catálogo mostram o estoque novo na hora (P-1406). Depois do commit: antes,
    // a 1ª visita leria o número velho e o guardaria. Sem baixa (dobro, sem estoque), nada muda.
    if (!doublePayment && !outOfStock) revalidateStock(req)
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    if (stage) {
      await reportOrderFailure(
        req,
        { transaction, payment, approvedAt, stage, ownTransaction: shouldCommit },
        error,
      )
    }
    throw error
  }
  return 'order-created'
}

/**
 * A criação do pedido de um pagamento aprovado falhou e já foi desfeita. A causa vai ao log: a
 * etapa, o nome e o código do erro e os nomes dos campos, nunca valor. Se a aprovação passou do
 * prazo (sem a hora dela, conta a criação da tentativa), o dono é avisado por e-mail, uma vez por
 * pagamento: a loja segue tentando sozinha (o MP reenvia e a conferência periódica relê), e o
 * aviso é para a falha que se repete. Sem marca na tentativa: nada muda no que barra a cliente.
 * Nunca lança: o erro que sobe é o da liquidação.
 */
async function reportOrderFailure(
  req: PayloadRequest,
  failure: {
    transaction: Transaction
    payment: PaymentResponse
    approvedAt: string | undefined
    stage: OrderStage
    /** A transação desfeita era da liquidação. Se era de quem chamou, ele desfaz: só o log. */
    ownTransaction: boolean
  },
  error: unknown,
): Promise<void> {
  const { payload } = req
  const { transaction, stage } = failure
  const paymentId = String(failure.payment.id)
  payload.logger.error({
    msg: ORDER_NOT_CREATED,
    transactionID: transaction.id,
    paymentId,
    stage,
    ...safeErrorFields(error),
    ...failedFields(error),
  })
  if (!failure.ownTransaction) return
  const since = Date.parse(failure.approvedAt ?? transaction.createdAt)
  if (!(Date.now() - since > ORDER_ALERT_AFTER_MS)) return
  try {
    // A releitura, a contagem e o aviso juntos, ou nada: se a fila recusa, a contagem volta e a
    // falha seguinte avisa.
    await inTransaction(req, async () => {
      // Lida de novo: outra liquidação pode já ter gravado o pedido (ou o commit desta valeu e só
      // a resposta se perdeu), e a tentativa encerrada nesse meio-tempo tem o aviso dela (o do
      // "aprovado sem pedido", que manda reembolsar). Só avisa da que a loja ainda vai tentar. A
      // liquidação de outro que ainda não gravou não aparece aqui: o aviso pode sair logo antes de
      // o pedido nascer, e o texto manda olhar o painel primeiro.
      const now = await payload.findByID({
        collection: 'transactions',
        id: transaction.id,
        depth: 0,
        disableErrors: true,
        overrideAccess: true,
        select: { status: true, order: true },
        req,
      })
      if (!now || !CLAIMABLE.includes(now.status) || now.order) return
      // O pedido existe e só não foi ligado à tentativa (o ramo do pedido já criado): não é
      // "pedido não criado".
      const { totalDocs: orders } = await payload.count({
        collection: 'orders',
        where: { transactions: { equals: transaction.id } },
        overrideAccess: true,
        req,
      })
      if (orders > 0) return
      if (!(await firstInWindow(req, 'paymentAlert', `pedido-nao-criado:${paymentId}`))) return
      await queueOwnerAlert(req, {
        kind: 'pedido-nao-criado',
        transaction: transaction.id,
        payment: paymentId,
      })
    })
  } catch (alertError) {
    payload.logger.error({
      msg: 'Pagamento aprovado: falha ao avisar o dono do pedido não criado',
      transactionID: transaction.id,
      paymentId,
      ...safeErrorFields(alertError),
    })
  }
}

/**
 * Os outros Pix abertos do carrinho comprado são cancelados pela fila (P-1127), enfileirada na
 * transação da compra: com ela, a tarefa existe; sem ela, não. Quem respondeu ao MP não espera.
 */
async function queueOtherPix(req: PayloadRequest, cart: number, paid: number): Promise<void> {
  await req.payload.jobs.queue({
    task: OTHER_PIX_TASK,
    queue: PAYMENT_QUEUE,
    input: { cart, paid },
    req,
  })
  markPaymentWork(req)
}

/**
 * A marca que não é de dinheiro e cede o lugar a outra: o "cartão parado" que depois fica mais de
 * 48 h em análise ganha a "análise longa", que deixa a cliente pagar de novo (D-0107).
 */
const replaceable = (issue: AttemptIssue): Where[] =>
  issue === ATTEMPT_ISSUES.longReview
    ? [{ paymentIssue: { equals: ATTEMPT_ISSUES.cardStuck } }]
    : []

/**
 * Grava a marca da tentativa que o MP aprovou sem virar pedido (P-1129, D-0045), com o evento
 * do histórico e o aviso ao dono, numa transação do banco; a troca só vale se ela ainda não tem
 * marca e segue no status lido: o 2º aviso do mesmo pagamento não grava nem avisa de novo
 * (false), e quem chama vai ao log só quando gravou. A já marcada, reembolsada ou contestada, que
 * volta a aprovada grava e avisa de novo: o dinheiro está outra vez sem pedido. O aviso que não
 * entra na fila desfaz a marca e o erro sobe: o MP reenvia (com a marca sem o aviso, o reenvio não
 * avisaria mais).
 * A "análise longa" e o "cartão parado" não são marcas de dinheiro: uma marca de dinheiro (aprovado
 * sem pedido, valor diferente) toma o lugar delas, com o aviso (P-1160). O contrário não: a de
 * dinheiro fica, e uma delas só entra na tentativa sem marca nenhuma, menos a "análise longa",
 * que toma o lugar do "cartão parado" (`replaceable`).
 */
export async function markAttempt(
  req: PayloadRequest,
  transaction: Transaction,
  payment: PaymentResponse,
  issue: AttemptIssue,
  kind: OwnerAlertKind,
): Promise<boolean> {
  const stored = transaction.mercadopago?.statusDetail
  // Já marcada: só vale de novo se o dinheiro tinha saído da loja, por cima do detalhe
  // lido (2 avisos juntos não gravam 2 vezes).
  const again: Where[] =
    isMoneyIssue(issue) &&
    isMoneyIssue(transaction.paymentIssue) &&
    (await wasGivenBack(req, transaction.id))
      ? [{ 'mercadopago.statusDetail': stored ? { equals: stored } : { exists: false } }]
      : []
  return inTransaction(req, async () => {
    const written = await writeAttempt(
      req,
      {
        and: [
          { id: { equals: transaction.id } },
          { status: { equals: transaction.status } },
          !isMoneyIssue(issue)
            ? { or: [{ paymentIssue: { exists: false } }, ...replaceable(issue)] }
            : { or: [withoutMoneyIssue, ...again] },
        ],
      },
      {
        paymentIssue: issue,
        // O detalhe da aprovação vai com a marca: o do reembolso ou da contestação, velho, diria que
        // o dinheiro não está com a loja (`isReleasedMoney`).
        ...(isMoneyIssue(issue) ? { mercadopago: { statusDetail: detailOf(payment) } } : {}),
      },
      payment.status,
    )
    if (written) {
      await queueOwnerAlert(req, { kind, transaction: transaction.id, payment: String(payment.id) })
    }
    return !!written
  })
}

/**
 * Roda `work` numa transação do banco (a de quem chama, se houver): o que ele grava fica junto,
 * ou nada fica, e o erro sobe.
 */
export async function inTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  const shouldCommit = await openTransaction(req)
  try {
    const result = await work()
    if (shouldCommit) await commitTransaction(req)
    return result
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
}

type PaidLine = { product?: number; variant?: number; quantity: number }

/**
 * Compra o carrinho da tentativa paga (D-0049), com a linha dele travada (`lockCart`) até o
 * commit da liquidação: dois pagamentos do mesmo carrinho e as edições do cliente (rotas de
 * item do plugin, `lockCartEdits`) passam um por vez. Devolve se é pagamento em dobro.
 * - Já comprado: em dobro, nada muda. Sumiu (apagado direto do banco): pedido normal.
 * - Senão o carrinho inteiro vira comprado, como no plugin. O que ele tem além da foto da
 *   tentativa (cada item e variação, em unidades; o que entrou depois de a foto ser tirada)
 *   vai para um carrinho novo da mesma conta, para outra compra.
 * Uma vez só: só a liquidação que tomou a tentativa (`processing`) chega aqui, na mesma
 * transação do pedido. A gravação é direta no banco (sem os hooks do carrinho): a conferência
 * de estoque e o subtotal do plugin poderiam recusar um pagamento já recebido.
 */
async function settleCart(req: PayloadRequest, cartID: number, paid: PaidLine[]): Promise<boolean> {
  const { payload } = req
  if (!(await lockCart(req, cartID))) {
    return !!(await payload.db.findOne({
      collection: 'carts',
      where: { id: { equals: cartID } },
      req,
    }))
  }
  // Lido com a linha já travada: o que a última edição gravou.
  const cart = (await payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: cartID } },
    req,
  }))!
  await payload.db.updateOne({
    collection: 'carts',
    where: { id: { equals: cartID } },
    data: { purchasedAt: new Date().toISOString() },
    options: { atomic: true },
    req,
  })
  const owed = unitsByItem(paid)
  const left: NonNullable<Cart['items']> = []
  for (const line of cart.items ?? []) {
    const key = itemKey(line)
    const taken = Math.min(owed.get(key) ?? 0, line.quantity)
    owed.set(key, (owed.get(key) ?? 0) - taken)
    if (line.quantity > taken) left.push({ ...line, quantity: line.quantity - taken })
  }
  if (left.length > 0) await moveLeftover(req, cart, left)
  return false
}

/**
 * O que sobrou da compra vira um carrinho novo da mesma conta (D-0049): o provider do plugin o
 * abre pelo carrinho da conta, que só lista os abertos (src/collections/Users). Carrinho sem
 * conta (a conta foi apagada com o Pix aberto, P-2106; ou tentativa de antes da D-0036) não tem
 * para onde levar a sobra: vai para o log, sem nada do cliente.
 */
async function moveLeftover(
  req: PayloadRequest,
  cart: Cart,
  left: NonNullable<Cart['items']>,
): Promise<void> {
  const customer = idOf(cart.customer)
  if (customer === undefined) {
    req.payload.logger.warn({
      msg: 'Sobra de carrinho sem conta: não foi para um carrinho novo',
      cartID: cart.id,
    })
    return
  }
  await req.payload.db.create({
    collection: 'carts',
    data: {
      customer,
      currency: cart.currency ?? 'BRL',
      // Linha nova, com id novo (no formato do Payload, 24 hexadecimais): a gravação direta
      // não passa pelos hooks que o criariam.
      items: left.map((line) => ({
        id: randomBytes(12).toString('hex'),
        product: idOf(line.product),
        variant: idOf(line.variant),
        quantity: line.quantity,
      })),
      // A mesma conta do carrinho (`cartSubtotal`): só o preço do que está publicado.
      subtotal: await linesSubtotal(req, left, cart.currency ?? 'BRL'),
    },
    req,
  })
}

/**
 * A compra que vale no carrinho, para o alerta da cobrança dupla: a outra tentativa dele já
 * liquidada cujo pedido não é também um pagamento em dobro (com 3 cobranças, a 2ª é), com o
 * pedido e o pagamento dela no MP. Só uma compra normal por carrinho (D-0049): ele vira
 * comprado na mesma transação dela.
 */
async function firstPurchase(
  payload: Payload,
  cartID: number,
  transactionID: number,
): Promise<{ order?: number; paymentId?: string } | undefined> {
  // Fora da transação da liquidação (sem `req`): no Postgres, uma consulta que falha dentro
  // dela a aborta inteira, e o `catch` de quem chama não salvaria o pedido. A outra compra já
  // está gravada: o carrinho só se marca comprado na transação dela, que terminou antes.
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    sort: 'createdAt',
    where: {
      and: [
        { cart: { equals: cartID } },
        { id: { not_equals: transactionID } },
        { order: { exists: true } },
        // No adaptador do Postgres, o `not_equals` inclui o vazio (o pedido sem problema).
        { 'order.stockIssue': { not_equals: DOUBLE_PAYMENT } },
      ],
    },
  })
  const first = docs[0]
  return first && { order: idOf(first.order), paymentId: first.mercadopago?.paymentId ?? undefined }
}

type StockItem = {
  product?: number
  variant?: number
  variantTitle?: string | null
  quantity: number
}

/**
 * Por que a baixa não passou, e em qual item (só ids e números, para o log): faltou estoque, o item
 * foi apagado de vez, ou a variação dele foi. `line`: a posição do item no pedido, a partir de 1,
 * que existe mesmo quando o item apagado já não tem id. `itemID`: o do item que faltou; na variação
 * apagada, o do produto dela. `wanted`: quantas unidades o pedido tem dele.
 */
type Shortage = {
  reason: 'sem-estoque' | 'item-apagado' | 'variacao-apagada'
  line: number
  itemCollection?: StockCollection
  itemID?: number
  wanted: number
}

/**
 * Baixa o estoque de todos os itens ou de nenhum; devolve `null`, ou o que impediu (`Shortage`).
 * Cada baixa é um único `UPDATE … SET inventory = inventory - q WHERE id = ? AND inventory >= q`
 * (`incStock`, a mesma do "Ajustar estoque"): dois webhooks pelo último item não passam os
 * dois, e a última versão do item (a que o painel abre) recebe o número novo. Sempre na
 * ordem (coleção, id): dois pedidos com os mesmos itens travam as linhas na
 * mesma sequência e não entram em deadlock no Postgres.
 * O item que tinha variação na compra (o nome dela está no retrato) e chega sem ela, porque foi
 * apagada de vez, conta como sem estoque: nunca baixa o do produto no lugar dela.
 */
async function takeStock(req: PayloadRequest, unordered: StockItem[]): Promise<Shortage | null> {
  const items = unordered
    .map((item, index) => ({ ...item, line: index + 1 }))
    .sort((a, b) => {
      const ca = a.variant ? 'variants' : 'products'
      const cb = b.variant ? 'variants' : 'products'
      return ca.localeCompare(cb) || (a.variant ?? a.product ?? 0) - (b.variant ?? b.product ?? 0)
    })
  const taken: { collection: StockCollection; id: number; quantity: number }[] = []

  for (const item of items) {
    const collection = item.variant ? 'variants' : 'products'
    const id = item.variant ?? item.product
    const variantGone = item.variant === undefined && !!item.variantTitle
    const ok =
      id !== undefined &&
      !variantGone &&
      (await incStock(req, { collection, id }, -item.quantity)) !== null
    if (!ok) {
      // Devolve o que já baixou (soma: sem piso).
      for (const t of taken) await incStock(req, { collection: t.collection, id: t.id }, t.quantity)
      const gone =
        id === undefined ||
        variantGone ||
        !(await req.payload.db.findOne({
          collection,
          where: { id: { equals: id } },
          select: {},
          req,
        }))
      return {
        reason: variantGone ? 'variacao-apagada' : gone ? 'item-apagado' : 'sem-estoque',
        line: item.line,
        ...(id === undefined ? {} : { itemCollection: collection, itemID: id }),
        wanted: item.quantity,
      }
    }
    taken.push({ collection, id, quantity: item.quantity })
  }
  return null
}
