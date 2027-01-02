import type { PayloadRequest, TaskConfig, Where } from 'payload'

import { KNOWN_STATUSES } from '@/lib/checkout/notCharging'
import { cartPurchased } from '@/lib/checkout/purchase'
import { ATTEMPT_ISSUES, REFUNDED_DETAIL } from '@/lib/orderIssue'
import { PAYMENT } from '@/lib/payment'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { revalidatePendingStock } from '@/lib/stock/stockWrite'
import type { Transaction } from '@/payload-types'
import { settleByReference } from '@/payments/mercadopago/byReference'
import type { MercadoPagoGateway, PaymentResponse } from '@/payments/mercadopago/client'
import { jobRequest } from '@/payments/mercadopago/history'
import {
  cancelOpenCard,
  cancelPix,
  clearExtraMoney,
} from '@/payments/mercadopago/initiate/previousAttempts'
import { pixAwaitingCode } from '@/payments/mercadopago/orderMapping'
import {
  generatingPixExpired,
  markAttempt,
  NOT_FOUND_IN_MP,
  pixExpired,
  PIX_EXPIRY_MARGIN_MS,
  sameReference,
  settlePayment,
  updatePending,
  withoutMoneyIssue,
} from '@/payments/mercadopago/settle'

import { queueOpenChargebacks } from './chargebackNotice'
import { PAYMENT_CHECK_TASK, PAYMENT_QUEUE } from './names'
import { releaseStuckJobs } from './stuckJobs'

const MIN = 60_000

/**
 * Tentativa com o id do MP: a conferência só a lê depois desse tempo. Antes, o aviso do MP e a
 * tela cuidam dela (`/checkout/estado`: a tela consulta a cada 5 s, e o Mercado Pago é lido no
 * máximo a cada 10 s).
 */
const CHECK_AFTER_MS = 10 * MIN

/**
 * Tentativa sem o id do MP (a resposta da criação se perdeu, ou o cliente fechou a tela): só
 * depois da validade do Pix e da folga, quando ninguém mais a paga (P-1402).
 */
const CHECK_UNANSWERED_AFTER_MS = PAYMENT.pixExpirationMinutes * MIN + PIX_EXPIRY_MARGIN_MS

/** De quanto em quanto tempo a conferência roda (o `cron` da tarefa). */
const CHECK_EVERY_MS = 10 * MIN

/** Tentativas lidas por rodada, no máximo, em cada grupo: as rodadas seguintes pegam o resto, em rodízio. */
const PER_RUN = { open: 25, closed: 10, refunded: 5, held: 5, paid: 15 } as const

/** Tentativa encerrada sem pedido: relida por esse tempo, para pegar a aprovação tardia. */
const RECHECK_CLOSED_MS = 7 * 24 * 60 * MIN

/**
 * Tentativa fechada como estornada ou contestada, sem pedido, ou com a marca de dinheiro: relida por
 * esse tempo, porque uma contestação leva semanas e pode voltar a aprovada (dinheiro sem pedido), e
 * o aviso do reembolso que o dono fez no Mercado Pago pode se perder.
 */
const RECHECK_REFUNDED_MS = 120 * 24 * 60 * MIN

/**
 * Os detalhes gravados da que tem marca de dinheiro e o dinheiro ainda está com a loja: aprovada,
 * também com estorno parcial. O dono já foi avisado e ainda não reembolsou tudo.
 */
const HELD_DETAILS = ['accredited', 'approved', 'partially_refunded']
/** Com qualquer detalhe fora destes, também um que a loja não conhece, a marcada está em disputa. */
const NOT_IN_DISPUTE = [...HELD_DETAILS, REFUNDED_DETAIL]

/** Tentativa com pedido: relida por esse tempo, para pegar estorno e contestação (D-0038). */
const RECHECK_PAID_MS = 120 * 24 * 60 * MIN

/**
 * Cartão em análise no MP há mais que isso (D-0043): a conferência tenta cancelá-lo; se o MP não
 * deixa, marca e avisa o dono, e a marca deixa a cliente pagar de novo (D-0107).
 */
const LONG_REVIEW_MS = 48 * 60 * MIN

/**
 * Cartão aberto há mais que isso, contado da criação (acima dos 40 min do desafio do 3DS), fora da
 * análise: pendente no MP (o desafio que ninguém concluiu, a order criada ou pedindo outra ação), a
 * conferência o cancela; numa situação que a loja não conhece, ou com a leitura sem a referência
 * dele, marca e avisa o dono, uma vez. O texto do aviso diz "1 hora" (`OWNER_ALERTS`).
 */
const CARD_OPEN_MAX_MS = 60 * MIN

/**
 * Pix em análise no MP há mais que isso, contado da criação (item 2.9 da auditoria, decisão do
 * dono de 17/12/2026): o aviso ao dono, uma vez. Não se cancela: o Pix em análise pode virar pago.
 */
const PIX_LONG_REVIEW_MS = 24 * 60 * MIN

/**
 * Tempo da rodada: depois dele, nenhuma leitura nova começa (cada uma tem o seu limite no
 * cliente do MP). Fica bem abaixo do tempo em que a tarefa conta como presa (`STUCK_AFTER_MS`).
 */
const RUN_BUDGET_MS = 2 * MIN

const CHECK_FAILED = 'Conferência periódica: falha ao conferir a tentativa'
const OUT_OF_TIME = 'Conferência periódica: a rodada parou pelo tempo; o resto fica para a próxima'
/** Só os ids e a situação (P-2082): a tentativa segue aberta, contando como cobrando. */
const UNKNOWN_STATUS =
  'Conferência periódica: tentativa aberta numa situação que a loja não conhece'
/** O Pix sendo gerado que passou da validade (decisão C do dono, 17/12/2026, P-1106). */
const GENERATING_EXPIRED =
  'ALERTA: Pix sem código passou da validade: tentativa fechada como vencida'
/** O Pix em análise no MP há mais de 24 h (item 2.9). */
const PIX_LONG_REVIEW = 'ALERTA: Pix em análise no Mercado Pago há mais de 24 h: conferir'
/** O cartão pendente há mais de 1 h que o MP não deixou cancelar. */
const CARD_STUCK =
  'ALERTA: cartão pendente no Mercado Pago há mais de 1 hora, não cancelado: conferir'
/** O cartão aberto há mais de 1 h numa situação que a loja não conhece, ou sem a referência dele. */
const CARD_UNCHECKED =
  'ALERTA: cartão há mais de 1 hora numa situação que a loja não consegue conferir: conferir'

/**
 * A conferência periódica (D-0037, P-1121): relê no MP, a mais velha primeiro, as tentativas que
 * o aviso e a tela deixaram para trás, e aplica o que o MP diz, como o webhook (`settlePayment`):
 * - abertas com o id do MP, criadas há mais de 10 min: o aprovado vira pedido (aviso perdido), o
 *   recusado fecha; o Pix vencido que o MP ainda mantém pendente fecha como vencido; o cartão em
 *   análise há mais de 48 h é cancelado no MP, ou marcado e avisado, e não barra mais a compra
 *   (D-0043, D-0107); o cartão pendente há mais de 1 h é cancelado no MP, ou marcado e avisado; o
 *   numa situação que a loja não conhece, ou lido sem a referência dele, há mais de 1 h, é marcado e
 *   avisado; o Pix em análise há mais de 24 h é marcado e avisado, e segue aberto (item 2.9);
 * - abertas sem o id, mais velhas que a validade do Pix: busca pela referência e aplica o que
 *   achar; nada no MP fecha como não encontrada (P-1402);
 * - encerradas sem pedido nos últimos 7 dias: a aprovação tardia vira a marca "aprovado sem
 *   pedido" e o aviso (P-1129);
 * - estornadas ou contestadas sem pedido, criadas nos últimos 120 dias: a que volta a aprovada
 *   ganha a mesma marca, e a contestação que anda avisa o dono; também a marcada que a cliente
 *   contestou, que está liberada e, aprovada de novo, volta a barrar;
 * - marcadas com dinheiro sem pedido, criadas nos últimos 120 dias: o reembolso libera a conta da
 *   cliente, também sem o aviso do MP (P-2081);
 * - pagas, criadas nos últimos 120 dias: o estorno e a contestação marcam o pedido (D-0038).
 * As abertas primeiro: são as que seguram a cliente. A falha de uma tentativa vai ao log, só com
 * o id, e não para as outras: a rodada seguinte tenta de novo. `now`: o relógio das idades;
 * `scope`: só as tentativas que batem com ele (os testes adiantam o relógio e olham só as suas).
 */
export async function runPaymentCheck(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  { now = Date.now(), scope }: { now?: number; scope?: Where } = {},
): Promise<{ checked: number; failed: number }> {
  req = jobRequest(req, 'conferencia')
  const started = Date.now()
  let checked = 0
  let failed = 0
  // A tentativa que a leitura muda de grupo (a contestada que volta a aprovada) não é lida 2 vezes.
  const seen = new Set<number>()
  // Antes dos grupos: uma consulta e poucas entradas na fila, que a rodada sem tempo não pula. A
  // falha dela não para a conferência das tentativas.
  try {
    await queueOpenChargebacks(req, { now, scope })
  } catch (error) {
    req.payload.logger.error({
      msg: 'Contestação: falha na releitura diária',
      ...safeErrorFields(error),
    })
  }
  for (const group of GROUPS) {
    const where = scope ? { and: [group.where(now), scope] } : group.where(now)
    const attempts = await rotatingPage(req, where, PER_RUN[group.name], now)
    for (const tx of attempts) {
      if (Date.now() - started > RUN_BUDGET_MS) {
        // Sem este registro, ninguém sabe que a rodada parou no meio (P-2083).
        req.payload.logger.warn({ msg: OUT_OF_TIME, group: group.name, checked, failed })
        return { checked, failed }
      }
      if (seen.has(tx.id)) continue
      seen.add(tx.id)
      checked++
      try {
        await checkAttempt(req, client, tx, now)
      } catch (error) {
        failed++
        req.payload.logger.error({
          msg: CHECK_FAILED,
          transactionID: tx.id,
          ...safeErrorFields(error),
        })
      }
    }
  }
  return { checked, failed }
}

const before = (now: number, ms: number) => new Date(now - ms).toISOString()
/** Encerradas sem pedido. */
const CLOSED: Transaction['status'][] = ['failed', 'cancelled', 'expired', 'refunded']
const withId: Where = { 'mercadopago.paymentId': { exists: true } }
const moneyIssue: Where = {
  paymentIssue: { in: [ATTEMPT_ISSUES.approvedWithoutOrder, ATTEMPT_ISSUES.amountMismatch] },
}

/** Os grupos de tentativas da conferência, na ordem em que são lidos. */
const GROUPS: { name: keyof typeof PER_RUN; where: (now: number) => Where }[] = [
  {
    name: 'open',
    where: (now): Where => ({
      and: [
        { status: { equals: 'pending' } },
        { paymentMethod: { equals: 'mercadopago' } },
        {
          or: [
            { and: [withId, { createdAt: { less_than: before(now, CHECK_AFTER_MS) } }] },
            {
              and: [
                { 'mercadopago.paymentId': { exists: false } },
                { 'mercadopago.reference': { exists: true } },
                { createdAt: { less_than: before(now, CHECK_UNANSWERED_AFTER_MS) } },
              ],
            },
          ],
        },
      ],
    }),
  },
  {
    // Sem marca de dinheiro: a marcada já foi avisada. A "análise longa" segue lida: o cartão
    // aprovado depois que ela fechou é dinheiro sem pedido (P-1160). A não encontrada (sem id) é
    // buscada pela referência.
    name: 'closed',
    where: (now): Where => ({
      and: [
        { status: { in: ['failed', 'cancelled', 'expired'] } },
        { paymentMethod: { equals: 'mercadopago' } },
        withoutMoneyIssue,
        { updatedAt: { greater_than: before(now, RECHECK_CLOSED_MS) } },
        {
          or: [withId, { 'mercadopago.statusDetail': { equals: NOT_FOUND_IN_MP } }],
        },
      ],
    }),
  },
  {
    // A com marca de dinheiro, aqui só a contestada: a cliente pode comprar, e a que volta a
    // aprovada tem de barrar e avisar.
    name: 'refunded',
    where: (now): Where => ({
      and: [
        {
          or: [
            { and: [{ status: { equals: 'refunded' } }, withoutMoneyIssue, withId] },
            {
              and: [
                { status: { in: CLOSED } },
                moneyIssue,
                { 'mercadopago.statusDetail': { not_in: NOT_IN_DISPUTE } },
                { 'mercadopago.reference': { exists: true } },
              ],
            },
          ],
        },
        { paymentMethod: { equals: 'mercadopago' } },
        { createdAt: { greater_than: before(now, RECHECK_REFUNDED_MS) } },
      ],
    }),
  },
  {
    // O dinheiro sem pedido que ainda está com a loja, à espera do reembolso. Com teto próprio: não
    // tira a vez das contestadas. Sem o detalhe gravado, também: o `not_in` de cima não pega o vazio.
    name: 'held',
    where: (now): Where => ({
      and: [
        { status: { in: CLOSED } },
        moneyIssue,
        {
          or: [
            { 'mercadopago.statusDetail': { exists: false } },
            { 'mercadopago.statusDetail': { in: HELD_DETAILS } },
          ],
        },
        { 'mercadopago.reference': { exists: true } },
        { paymentMethod: { equals: 'mercadopago' } },
        { createdAt: { greater_than: before(now, RECHECK_REFUNDED_MS) } },
      ],
    }),
  },
  {
    // A paga: o estorno e a contestação dela são daquele pedido.
    name: 'paid',
    where: (now): Where => ({
      and: [
        { status: { equals: 'succeeded' } },
        withId,
        { paymentMethod: { equals: 'mercadopago' } },
        { createdAt: { greater_than: before(now, RECHECK_PAID_MS) } },
      ],
    }),
  },
]

/**
 * Uma página do grupo, a mais velha primeiro. Mais que uma rodada: cada rodada lê uma página, em
 * rodízio pelo relógio; as que nunca se resolvem (o MP não acha o pagamento) não seguram as
 * outras para sempre.
 */
async function rotatingPage(
  req: PayloadRequest,
  where: Where,
  limit: number,
  now: number,
): Promise<Transaction[]> {
  const page = (n: number) =>
    req.payload.find({
      collection: 'transactions',
      where,
      sort: 'createdAt',
      limit,
      page: n,
      depth: 0,
      overrideAccess: true,
      req,
    })
  const first = await page(1)
  if (first.totalPages <= 1) return first.docs
  const turn = (Math.floor(now / CHECK_EVERY_MS) % first.totalPages) + 1
  return turn === 1 ? first.docs : (await page(turn)).docs
}

async function checkAttempt(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  now: number,
): Promise<void> {
  const paymentId = tx.mercadopago?.paymentId
  if (!paymentId) {
    await settleByReference(req, client, tx, { now, via: 'conferência periódica' })
    return
  }
  const payment = await client.getPayment(paymentId)
  const open = tx.status === 'pending' && sameReference(tx, payment)
  const unknown = !KNOWN_STATUSES.has(payment.status ?? '')
  if (open && unknown) {
    req.payload.logger.error({
      msg: UNKNOWN_STATUS,
      transactionID: tx.id,
      paymentId,
      // A situação lida na API do MP, nunca a de um aviso; cortada, para o log não crescer.
      status: payment.status?.slice(0, 40),
    })
  }
  // O meio: o da leitura, ou o gravado na tentativa (a order do Pix sendo gerado pode vir sem
  // ele, P-1106); sem nenhum dos dois, cartão (só o Pix fica de fora).
  const pix = (payment.payment_method_id ?? tx.mercadopago?.paymentMethodId) === 'pix'
  // Sem marca, ou só o "cartão parado": a marca não para as tentativas de resolvê-lo (o MP que caiu
  // numa rodada pode cancelar na seguinte, e o que vai para a análise ainda chega às 48 h). O aviso
  // sai uma vez só: o `markAttempt` não grava de novo a mesma marca.
  const unmarkedCard = !tx.paymentIssue || tx.paymentIssue === ATTEMPT_ISSUES.cardStuck
  // O cartão aberto que passou de 1 h (`CARD_OPEN_MAX_MS`): ele prende a conta inteira da cliente
  // (o pagamento novo responde "sendo confirmado"), e nada mais o resolveria.
  const cardOverdue =
    tx.status === 'pending' &&
    !pix &&
    tx.mercadopago?.paymentMethodId !== 'pix' &&
    now - Date.parse(tx.createdAt) >= CARD_OPEN_MAX_MS &&
    unmarkedCard
  // Pendente no MP: cancelado pelo caminho do desafio abandonado, que aplica a resposta e relê se
  // falhar (o aprovado no meio vira pedido); só a order criada ou pedindo ação, nunca a aprovada.
  if (cardOverdue && open && payment.status === 'pending') {
    await endOpenCard(req, client, tx, payment)
    return
  }
  // Numa situação que a loja não conhece, ou a leitura que não confirma a referência dele: a
  // marca e o aviso, uma vez. Segue aberto e lido (o que o MP disser depois ainda vale).
  if (cardOverdue && (unknown || !sameReference(tx, payment))) {
    const marked = await markAttempt(
      req,
      tx,
      payment,
      ATTEMPT_ISSUES.cardStuck,
      'cartao-sem-conferencia',
    )
    if (marked) req.payload.logger.error({ msg: CARD_UNCHECKED, transactionID: tx.id, paymentId })
  }
  // O Pix criado sem código que o MP ainda gera (P-1106): ninguém o paga até o código chegar,
  // e a API não o cancela. Passada a validade com a folga, fecha como vencido (decisão C do dono,
  // 17/12/2026: libera o carrinho), com o alerta no log e sem e-mail; se o MP um dia o aprovar,
  // a liquidação marca o "aprovado sem pedido" e avisa o dono. Antes disso, espera. A order
  // sendo processada pode vir sem a referência (P-1106): a leitura é a do id gravado nesta
  // tentativa, e só uma referência DIFERENTE diz que não é dela (sem isso, o carrinho ficaria
  // preso: o pagamento novo responde 503 enquanto a leitura não confirma a referência).
  const ownGenerating = tx.status === 'pending' && (open || !payment.external_reference)
  if (ownGenerating && pixAwaitingCode(payment, tx.mercadopago)) {
    if (!generatingPixExpired(tx, payment, now)) return
    const closed = await updatePending(
      req,
      tx.id,
      { status: 'expired', mercadopago: { statusDetail: 'expired' } },
      payment.status,
    )
    if (closed) req.payload.logger.error({ msg: GENERATING_EXPIRED, transactionID: tx.id })
    return
  }
  // O Pix vencido que o MP ainda mantém pendente (ele o fecha sozinho só até 30 dias depois):
  // ninguém o paga mais. Fecha como vencido; se o MP um dia o aprovar, a liquidação marca o
  // "aprovado sem pedido" e avisa o dono.
  if (open && payment.status === 'pending' && pix && pixExpired(payment, now)) {
    await updatePending(
      req,
      tx.id,
      { status: 'expired', mercadopago: { statusDetail: 'expired' } },
      payment.status,
    )
    return
  }
  // O Pix ainda pagável de um carrinho já comprado: a fila (`outrosPix`) devia tê-lo cancelado e
  // desistiu, ou o código chegou depois. A conferência o cancela, como a fila faria; o que ficar
  // aberto vai ao log no `cancelPix`.
  if (open && payment.status === 'pending' && pix && (await txCartPurchased(req, tx))) {
    await cancelPix(req, client, tx, payment)
    return
  }
  if (
    open &&
    payment.status === 'in_process' &&
    !pix &&
    now - Date.parse(tx.createdAt) >= LONG_REVIEW_MS &&
    unmarkedCard
  ) {
    await endLongReview(req, client, tx, paymentId)
    return
  }
  // O Pix em análise no MP (o Pix sendo gerado já saiu acima) não tem prazo e prende o carrinho
  // (item 2.9): passadas 24 h, a marca "análise longa" e o aviso ao dono, uma vez. Não fecha a
  // tentativa nem pede o cancelamento: pode virar pago, e a liquidação segue valendo.
  if (
    open &&
    payment.status === 'in_process' &&
    pix &&
    now - Date.parse(tx.createdAt) >= PIX_LONG_REVIEW_MS &&
    !tx.paymentIssue
  ) {
    const marked = await markAttempt(req, tx, payment, ATTEMPT_ISSUES.longReview, 'pix-em-analise')
    if (marked) {
      req.payload.logger.error({ msg: PIX_LONG_REVIEW, transactionID: tx.id, paymentId })
    }
    return
  }
  await settlePayment(req, payment)
  // Paga, com outro pagamento de valor diferente da mesma compra: o aviso do reembolso dele pode se perder.
  if (tx.status === 'succeeded') await clearExtraMoney(req, client, tx)
}

/**
 * O cartão pendente há mais de 1 h: cancelado no MP (`cancelOpenCard`, que aplica a resposta, relê
 * se falhar e nunca fecha a tentativa sem a resposta do MP). Ainda pendente (o MP recusou ou não
 * respondeu): a marca "cartão parado" e o aviso ao dono, uma vez.
 */
async function endOpenCard(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  payment: PaymentResponse,
): Promise<void> {
  if ((await cancelOpenCard(req, client, tx)) !== 'open') return
  const marked = await markAttempt(req, tx, payment, ATTEMPT_ISSUES.cardStuck, 'cartao-parado')
  if (marked) {
    req.payload.logger.error({
      msg: CARD_STUCK,
      transactionID: tx.id,
      paymentId: tx.mercadopago?.paymentId,
    })
  }
}

/** O carrinho da tentativa já foi comprado (`purchasedAt`), ou nem existe mais. */
async function txCartPurchased(req: PayloadRequest, tx: Transaction): Promise<boolean> {
  const cartID = typeof tx.cart === 'object' && tx.cart ? tx.cart.id : tx.cart
  return cartID != null && (await cartPurchased(req.payload, cartID, req))
}

/**
 * O cartão em análise há mais de 48 h (D-0043, D-0107): cancela no MP e aplica a resposta
 * (cancelado fecha a tentativa e libera o Pix do carrinho). A API de Orders só cancela a order
 * `created` ou `action_required` (documentação, 11/12/2026): a em análise costuma ser recusada.
 * Recusado, ou ainda em análise: a marca "análise longa" e o aviso ao dono, uma vez só.
 */
async function endLongReview(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  paymentId: string,
): Promise<void> {
  let payment
  try {
    payment = await client.cancelPayment(paymentId)
  } catch (error) {
    req.payload.logger.warn({
      msg: 'Conferência periódica: o Mercado Pago não cancelou o cartão em análise',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
    payment = await client.getPayment(paymentId)
  }
  if (payment.status !== 'in_process') {
    await settlePayment(req, payment)
    return
  }
  const marked = await markAttempt(req, tx, payment, ATTEMPT_ISSUES.longReview, 'cartao-em-analise')
  if (marked) {
    req.payload.logger.error({
      msg: 'ALERTA: cartão em análise no Mercado Pago há mais de 48 h: conferir',
      transactionID: tx.id,
      paymentId,
    })
  }
}

export const paymentCheckTask = (
  gateway: () => MercadoPagoGateway,
): TaskConfig<typeof PAYMENT_CHECK_TASK> => ({
  slug: PAYMENT_CHECK_TASK,
  label: 'Conferir os pagamentos abertos no Mercado Pago',
  // Uma rodada de cada vez: o agendamento já não põe outra enquanto esta não termina.
  concurrency: { key: () => PAYMENT_CHECK_TASK, exclusive: true },
  // Sem tentar de novo: a rodada seguinte vem em 10 min.
  retries: 0,
  outputSchema: [
    { name: 'checked', type: 'number', required: true },
    { name: 'failed', type: 'number', required: true },
  ],
  schedule: [
    {
      cron: '*/10 * * * *',
      queue: PAYMENT_QUEUE,
      hooks: {
        // A cada vez que a fila confere a agenda (a cada minuto): solta as presas antes, também
        // uma conferência presa, que seguraria as próximas para sempre.
        beforeSchedule: async (args) => {
          try {
            await releaseStuckJobs(args.req)
          } catch (error) {
            args.req.payload.logger.error({
              msg: 'Fila do pagamento: falha ao soltar as tarefas presas',
              ...safeErrorFields(error),
            })
          }
          // A vitrine da venda fechada fora de um pedido do Next (P-1193): pela rota, revalida.
          revalidatePendingStock(args.req)
          return args.defaultBeforeSchedule(args)
        },
      },
    },
  ],
  handler: async ({ req }) => {
    const output = await runPaymentCheck(req, gateway())
    return { output }
  },
})
