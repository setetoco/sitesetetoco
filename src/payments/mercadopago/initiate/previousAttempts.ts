import type { PayloadRequest } from 'payload'

import { formatBRL } from '@/lib/locale'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { isUnsettledMoney } from '@/lib/checkout/purchase'
import { ATTEMPT_ISSUES, DISPUTE_DETAILS, REFUNDED_DETAIL } from '@/lib/orderIssue'
import { idOf } from '@/lib/product/stock'
import { firstInWindow } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Cart, Transaction } from '@/payload-types'
import { queueDiscardedPix } from '@/payments/jobs/otherPixTask'
import { queueOwnerAlert } from '@/payments/jobs/ownerAlert'
import { logFailure } from '@/payments/jobs/tries'

import { cartCharge, PaymentError, PURCHASED } from '../amount'
import type { MercadoPagoGateway, PaymentResponse, PaymentSearchResult } from '../client'
import { pixAwaitingCode } from '../orderMapping'
import { writeAttempt } from '../history'
import {
  amountMatches,
  APPROVED_WITHOUT_ORDER,
  closeNotFound,
  detailOf,
  inTransaction,
  ISSUE_WITHOUT_ORDER,
  lastRead,
  markAttempt,
  moneyAlertOf,
  pixExpired,
  PREVIOUS_ATTEMPT_GRACE_MS,
  sameReference,
  type SettleResult,
  settlePayment,
  updatePending,
} from '../settle'

// Sem prometer e-mail: a loja só manda e-mail de pedido na etapa 12 (docs/02-planejamento/roadmap.md).
export const CONFIRMING = 'Seu pagamento está sendo confirmado. Não pague de novo.'
const IN_PROGRESS =
  'Seu pagamento anterior ainda está em andamento. Aguarde um instante antes de tentar de novo.'
/**
 * As 2 recusas de tentativa em curso (409), com o `code` que a tela lê: sem ele, ela
 * manda ao carrinho (como no "já comprado"), e o cliente perderia o CPF digitado. Levam a
 * referência da tentativa em curso (UUID que não se adivinha; sem ela, nada) para a tela
 * esperar por ela (`GET /checkout/estado?ref=`).
 */
const ongoing = (message: string, code: string, reference: string | null | undefined) =>
  new PaymentError(message, 409, { code, ...(reference ? { details: { reference } } : {}) })
export const confirming = (reference: string | null | undefined) =>
  ongoing(CONFIRMING, 'confirmando', reference)
export const inProgress = (reference: string | null | undefined) =>
  ongoing(IN_PROGRESS, 'em_andamento', reference)
// Texto do dono (17/12/2026, P-1106): o Pix criado sem código ainda (o MP o gera depois).
const PIX_GENERATING =
  'Um código Pix desta compra ainda está sendo gerado. Aguarde um instante e tente de novo.'
/**
 * O Pix desta compra criado sem código (`pixAwaitingCode`): não está em análise, e ninguém o
 * paga até o código chegar; mas ele pode chegar a qualquer instante. É espera, como o
 * `confirmando`, com o texto verdadeiro. A API só cancela a order `created`/`action_required`.
 */
const pixGenerating = (reference: string | null | undefined) =>
  ongoing(PIX_GENERATING, 'pix_gerando', reference)
// Texto do dono (23/12/2026): a espera pode ser longa, e a cliente precisa saber com quem falar.
const UNCONFIRMED =
  'Estamos conferindo seu pagamento anterior. Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.'
/**
 * O `code` do 503 da tentativa anterior não confirmada (P-1112): a tela fica sem botão de pagar e
 * consulta a rota `POST /checkout/anterior` até saber se pode pagar.
 */
const PREVIOUS_UNCONFIRMED = 'conferindo_anterior'
export const unconfirmedPrevious = () =>
  new PaymentError(UNCONFIRMED, 503, { code: PREVIOUS_UNCONFIRMED })
const SWITCH_FAILED =
  'Não foi possível trocar a forma de pagamento agora. Tente de novo em instantes.'
/** O Pix anterior que não cancelou, quando o pagamento novo também é Pix (texto do dono). */
const NEW_CODE_FAILED = 'Não foi possível gerar um novo código agora. Tente de novo em instantes.'

/** Pode cobrar: fora de `NOT_CHARGING`. Pix pendente só cobra se o cliente pagar o QR. */
const charging = (p: PaymentSearchResult) =>
  !NOT_CHARGING.has(p.status ?? '') && !(p.status === 'pending' && p.payment_method_id === 'pix')

/**
 * Em análise no MP, ou numa situação que a loja não conhece (também sem nenhuma): pode virar pago.
 * Fora daqui, o aprovado, que é liquidado, e o pendente, que se cancela.
 */
const undecided = (p: Pick<PaymentResponse, 'status'>): boolean =>
  p.status !== 'approved' && p.status !== 'pending' && !NOT_CHARGING.has(p.status ?? '')

/**
 * A leitura do pagamento gravado na tentativa não confirma que ele é dela (sem a referência,
 * ou com outra; no sandbox, uma order ainda sendo processada pode vir sem ela, P-1106) e ainda
 * pode cobrar: nada diz que fechou. Pix pendente vencido (com a folga) ninguém paga mais.
 */
const unconfirmedRead = (tx: Transaction, p: PaymentResponse) =>
  !sameReference(tx, p) &&
  !NOT_CHARGING.has(p.status ?? '') &&
  !(p.status === 'pending' && pixExpired(p))

/**
 * A encerrada (vencida ou cancelada) há menos que isso, sem marca, também é lida antes de cobrar:
 * o MP pode tê-la aprovado, e o aviso dele ainda não chegou. Depois disso, a conferência periódica,
 * que a relê por 7 dias, já marcou a aprovada; a que segue em análise, não, e se for aprovada depois o
 * dono é avisado.
 */
const RECENTLY_CLOSED_MS = 24 * 60 * 60_000

/**
 * Encerradas lidas por vez, no máximo (D-0090). Acima disso, nenhuma delas é lida e nada novo é
 * cobrado ("estamos conferindo"), até as vencidas e canceladas saírem da janela de
 * `RECENTLY_CLOSED_MS`; a estornada conta em qualquer idade. As abertas com o id do pagamento e as
 * com dinheiro sem pedido seguem lidas. A aberta sem o id, o "Pagar" não busca: fica para a rota
 * `/checkout/anterior` e a conferência periódica.
 */
const MAX_CLOSED_READS = 30
const tooManyClosed = (closed: Transaction[]) => closed.length > MAX_CLOSED_READS

const isOld = (tx: Transaction) =>
  Date.now() - Date.parse(tx.createdAt) >= PREVIOUS_ATTEMPT_GRACE_MS
/** O MP respondeu à tentativa: tem `paymentId`. */
const answered = (tx: Transaction) => !!tx.mercadopago?.paymentId
/**
 * Cartão já enviado ao MP, com ou sem resposta gravada: o meio pedido entra na transação
 * quando ela é criada, e sem resposta não se sabe se o MP cobrou (na dúvida, não cobra).
 * Com resposta e sem o meio gravado também conta: só o Pix fica de fora (com `paymentId`
 * é um QR mostrado, não cobrança).
 */
export const isCard = (tx: Transaction) =>
  (answered(tx) || !!tx.mercadopago?.paymentMethodId) && tx.mercadopago?.paymentMethodId !== 'pix'
/**
 * O cartão em análise há mais de 48 h que o MP não deixou cancelar (a marca "análise longa", D-0107,
 * que muda a D-0043): ele não barra mais a compra. Segue aberto e lido, e a aprovação tardia vira o
 * pedido "pagamento em dobro" (ou o da compra, se nada mais a pagou), com o aviso ao dono. O risco
 * de 2 cobranças é o aceito pelo dono (risco 14).
 */
export const releasedCard = (tx: Transaction): boolean =>
  tx.status === 'pending' && isCard(tx) && tx.paymentIssue === ATTEMPT_ISSUES.longReview
/** Pix com QR mostrado: o cliente pode tê-lo pago agora mesmo, antes de o webhook chegar. */
export const isPixShown = (tx: Transaction) =>
  answered(tx) && tx.mercadopago?.paymentMethodId === 'pix'
/**
 * Cartão com o desafio do 3DS mostrado (a resposta da criação foi `pending_challenge`, D-0039):
 * a cliente pode desistir dele e pagar de outro jeito, em qualquer idade (o desafio vale 40 min).
 */
const isChallengeShown = (tx: Transaction) =>
  answered(tx) && isCard(tx) && tx.mercadopago?.statusDetail === CHALLENGE_PENDING
/** O desafio do 3DS à espera da cliente (`action_required`/`pending_challenge` na order). */
export const CHALLENGE_PENDING = 'pending_challenge'
const challengeOpen = (p: PaymentResponse) =>
  p.status === 'pending' && p.status_detail === CHALLENGE_PENDING

/** Tentativas do carrinho com esses status. */
export async function attemptsOf(
  req: PayloadRequest,
  cartID: number | string,
  statuses: Transaction['status'][],
): Promise<Transaction[]> {
  const { docs } = await req.payload.find({
    collection: 'transactions',
    depth: 0,
    pagination: false,
    // Sem o histórico de cada uma, que ninguém usa aqui (no `createAttempt`, com o carrinho travado).
    joins: false,
    // Só o servidor chama, com a dona do carrinho já conferida, e a consulta é só dele.
    overrideAccess: true,
    where: { and: [{ cart: { equals: cartID } }, { status: { in: statuses } }] },
    req,
  })
  return docs
}

function unconfirmed(req: PayloadRequest, msg: string, tx: Transaction, error: unknown): never {
  req.payload.logger.error({ msg, transactionID: tx.id, ...safeErrorFields(error) })
  throw unconfirmedPrevious()
}

/**
 * Roda um passo que depende da tentativa `tx`. Falhou no meio (o banco): nada diz como ela ficou, e
 * quem paga recebe "estamos conferindo" (503), nunca "tente de novo". A recusa que o passo decidiu
 * segue; sem tentativa, o erro também.
 */
export async function orUnconfirmed<T>(
  req: PayloadRequest,
  tx: Transaction | undefined,
  step: () => Promise<T>,
): Promise<T> {
  try {
    return await step()
  } catch (error) {
    if (!tx || error instanceof PaymentError) throw error
    return unconfirmed(req, 'Falha ao conferir a tentativa anterior', tx, error)
  }
}

/**
 * Aprovado no MP e sem pedido aqui: o `settlePayment` não o aplicou (valor ou moeda
 * diferentes dos da tentativa, referência de outra transação, tentativa já cancelada, vencida
 * ou estornada) e já mandou o erro ao log.
 * Aprovado só é "pago" com pedido: criado agora (`order-created`) ou por quem pegou a
 * transação antes (`already-settled`). É dinheiro recebido sem pedido: quem chama não
 * responde "já comprado" nem cobra de novo por cima.
 */
const approvedWithoutOrder = (
  payment: Pick<PaymentResponse, 'status'>,
  applied: SettleResult,
): boolean =>
  payment.status === 'approved' &&
  applied !== 'order-created' &&
  applied !== 'already-settled' &&
  // Pedido pago estornado em parte depois: o pedido existe.
  applied !== 'issue-marked'

/**
 * Cancela no MP o Pix com QR mostrado e aplica a resposta como o webhook faria (a
 * transação fecha `cancelled`). O MP recusou ou não respondeu: lê o Pix de novo,
 * porque o cliente pode tê-lo pago agora mesmo; pago → vira pedido (`paid`). Devolve
 * como o Pix ficou (`open`: continua pendente ou a leitura falhou; `reviewing`: em análise
 * no MP, `in_review`, e pode virar pago; `unknown`: numa situação que a loja não conhece, que
 * também pode; `unsettled`: aprovado no MP e sem pedido aqui, `approvedWithoutOrder`; `generating`:
 * criado sem código ainda, `pixAwaitingCode`, que a API não cancela e que ninguém paga até o código
 * chegar, P-1106); quem chama decide o que isso impede. Sabido sendo gerado (`known`), nem tenta
 * cancelar. O que fica aberto vai ao log aqui (`logOpenPix`), com `known`, a última leitura que
 * quem chama já tinha, quando a de agora falhou. O Pix sendo gerado não é alerta: vai como aviso.
 */
export async function cancelPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  known?: PaymentResponse,
): Promise<'cancelled' | 'paid' | 'unsettled' | 'reviewing' | 'unknown' | 'open' | 'generating'> {
  if (known && pixAwaitingCode(known, tx.mercadopago)) return logGenerating(req, tx)
  const paymentId = tx.mercadopago!.paymentId!
  let payment: PaymentResponse | undefined
  try {
    payment = await client.cancelPayment(paymentId)
  } catch (error) {
    logFailure(req, {
      msg: 'Falha ao cancelar o Pix anterior no Mercado Pago',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
    try {
      payment = await client.getPayment(paymentId)
    } catch (rereadError) {
      // Sem a nova leitura não se sabe se o Pix foi pago: fica como não cancelado.
      logFailure(req, {
        msg: 'Falha ao ler de novo o Pix anterior no Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(rereadError),
      })
    }
  }
  if (payment) {
    let applied: SettleResult
    try {
      applied = await settlePayment(req, payment)
    } catch (error) {
      // O banco falhou ao aplicar a leitura: o Pix que o MP ainda tem aberto vai ao log mesmo
      // assim (o alerta, se pagável), e o erro segue para quem chama.
      if (payment.status !== 'approved' && payment.status !== 'cancelled') {
        logOpenPix(req, tx, payment)
      }
      throw error
    }
    if (approvedWithoutOrder(payment, applied)) return 'unsettled'
    if (payment.status === 'approved') return 'paid'
    if (payment.status === 'cancelled') return 'cancelled'
    if (pixAwaitingCode(payment, tx.mercadopago)) return logGenerating(req, tx)
  }
  logOpenPix(req, tx, payment ?? known)
  if (payment?.status === 'in_process') return 'reviewing'
  return payment && undecided(payment) ? 'unknown' : 'open'
}

/**
 * O Pix válido que o pagamento novo não conseguiu cancelar vai à fila: só ele (`only`), que a
 * tarefa relê antes de cancelar e tenta de novo, com o aviso ao dono se desistir. Uma tarefa por
 * Pix (`queueDiscardedPix`). A falha ao enfileirar vai ao log, e o 503 segue.
 */
async function discardLater(req: PayloadRequest, cartID: number | string, tx: Transaction) {
  const cart = idOf(cartID)
  try {
    if (cart === undefined) throw new Error('carrinho sem id')
    await queueDiscardedPix(req.payload, cart, tx.id)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Pix anterior não cancelado: o cancelamento não entrou na fila',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
  }
}

/** O Pix sendo gerado que não se cancela agora: aviso, só com o id da tentativa (P-1106). */
function logGenerating(req: PayloadRequest, tx: Transaction): 'generating' {
  req.payload.logger.warn({
    msg: 'Pix ainda sendo gerado no Mercado Pago: o cancelamento espera o código',
    transactionID: tx.id,
  })
  return 'generating'
}

/**
 * Cancela no MP o cartão pendente (a API de Orders só cancela a order `created` ou
 * `action_required`: o desafio do 3DS aberto, ou a order que ficou criada ou pedindo outra ação) e
 * aplica a resposta como o webhook faria: o cancelado não conta no teto de recusas da cliente, e o
 * recusado conta, porque é o banco que recusou antes do cancelamento. O MP recusou ou não
 * respondeu: lê de novo, porque a cliente pode ter concluído o desafio agora mesmo (aprovado →
 * vira pedido). A tentativa nunca fecha sem a resposta do MP.
 * Devolve: `settled` (a resposta aplicada já não é pendente), `paid` (virou pedido agora),
 * `unsettled` (aprovado no MP e sem pedido aqui, `approvedWithoutOrder`) ou `open` (ainda pendente,
 * ou a leitura falhou: vai ao log). Quem chama: o pagamento novo (a cliente desistiu do desafio) e
 * a conferência periódica (o cartão pendente há mais de 1 h).
 */
export async function cancelOpenCard(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
): Promise<'settled' | 'paid' | 'unsettled' | 'open'> {
  const paymentId = tx.mercadopago!.paymentId!
  let payment: PaymentResponse | undefined
  try {
    payment = await client.cancelPayment(paymentId)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao cancelar o cartão pendente anterior no Mercado Pago',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
    try {
      payment = await client.getPayment(paymentId)
    } catch (rereadError) {
      req.payload.logger.error({
        msg: 'Falha ao ler de novo o cartão pendente no Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(rereadError),
      })
    }
  }
  if (payment) {
    const applied = await settlePayment(req, payment)
    if (approvedWithoutOrder(payment, applied)) return 'unsettled'
    // Concluído no banco no meio e aprovado: o carrinho foi comprado agora.
    if (applied === 'order-created') return 'paid'
    // Cancelado, recusado, vencido, aprovado (o pedido já existia) ou em análise: aplicado, e o
    // resto da conferência decide (o `createAttempt` responde "já comprado" ou "sendo confirmado").
    if (payment.status !== 'pending') return 'settled'
  }
  req.payload.logger.warn({
    msg: 'Cartão pendente anterior não cancelado no Mercado Pago',
    transactionID: tx.id,
  })
  return 'open'
}

/** O alerta do Pix que o cancelamento deixou pagável (passo 3 do dono, 07/12/2026). */
const PIX_STILL_PAYABLE = 'ALERTA: Pix continua pagável no Mercado Pago (cancelamento falhou)'

/**
 * O alerta do Pix que o MP pôs em análise (`in_review`) no cancelamento: no sandbox (11/12/2026)
 * foi o Pix pago no instante do cancelamento, e a order ficou assim mais de 30 min, sem aviso.
 * Pode virar pago: a tentativa fica aberta e a conferência a acompanha (D-0045).
 */
const PIX_IN_REVIEW =
  'ALERTA: Pix em análise no Mercado Pago depois do cancelamento: pode ser aprovado'

/**
 * O Pix que ficou aberto no MP vai para o log, só com o id da tentativa (nada do cliente):
 * ainda pagável (pendente e dentro da validade, ou sem leitura que diga o contrário) → o
 * alerta, nível erro (o cliente pode pagar um QR que a loja quis cancelar; numa tentativa do meio
 * da fila, que a repete, nível aviso: `logFailure`); em análise no MP
 * (`in_review`) ou numa situação que a loja não conhece → o alerta dele, nível erro (pode virar pago);
 * vencido ou fechado por outro
 * motivo → o aviso (ninguém o paga mais).
 */
function logOpenPix(req: PayloadRequest, tx: Transaction, payment?: PaymentResponse): void {
  if (payment && undecided(payment)) {
    req.payload.logger.error({ msg: PIX_IN_REVIEW, transactionID: tx.id })
    return
  }
  const payable = !payment || (payment.status === 'pending' && !pixExpired(payment))
  if (payable) {
    // Na fila, a tarefa falha e se repete: o alerta só na última tentativa (P-1157).
    logFailure(req, { msg: PIX_STILL_PAYABLE, transactionID: tx.id })
    return
  }
  req.payload.logger.warn({
    msg: 'Pix anterior não cancelado no Mercado Pago',
    transactionID: tx.id,
  })
}

/** 409 `total_mudou`: a tela mostra o total novo dos produtos e pede para confirmar. */
export const totalChanged = (cents: number) =>
  new PaymentError(
    `O total dos produtos mudou para ${formatBRL(cents)}. Confira o novo total e confirme.`,
    409,
    { code: 'total_mudou', details: { cents } },
  )

/**
 * O carrinho não é mais o que ia ser cobrado: comprado (um pagamento dele virou pedido agora;
 * o que entrou depois foi para um carrinho novo, D-0049) → 409 "já comprado"; mudado em outra
 * aba → 409 `total_mudou` com o total de agora, e a tela relê o carrinho. Nunca cobra de novo o
 * que foi pago.
 */
export async function purchasedOrChanged(
  req: PayloadRequest,
  cartID: number | string,
): Promise<PaymentError> {
  // Com o `req`: dentro da trava da criação, a mesma conexão (sem ela, uma 2ª por pagamento).
  const cart = await req.payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: cartID } },
    req,
  })
  if (!cart || cart.purchasedAt) return new PaymentError(PURCHASED, 409)
  return totalChanged((await cartCharge(req, cart)).totalCents)
}

/**
 * Um pagamento do carrinho virou pedido agora: os outros Pix abertos dele são cancelados "se
 * der" (ninguém paga duas vezes); o que falhar vai para o log, e a resposta é sempre 409
 * (`purchasedOrChanged`: "já comprado"). `bought`: a tentativa que o comprou.
 */
async function refusePurchased(
  req: PayloadRequest,
  cartID: number | string,
  client: MercadoPagoGateway,
  bought: Transaction,
  otherOpenPix: Transaction[],
): Promise<never> {
  for (const tx of otherOpenPix) {
    try {
      // `paid`: o outro Pix também foi pago e já virou pedido "pagamento em dobro".
      // `unsettled`: aprovado sem pedido, e o erro já está no log.
      await cancelPix(req, client, tx)
    } catch (error) {
      req.payload.logger.error({
        msg: 'Falha ao cancelar o outro Pix do carrinho já comprado',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  throw await orUnconfirmed(req, bought, () => purchasedOrChanged(req, cartID))
}

/** As tentativas do carrinho que importam antes de cobrar de novo. */
export type PreviousAttempts = {
  /** Abertas, a resolver no MP. */
  open: Transaction[]
  /**
   * Encerradas sem marca que o MP pode ter aprovado sem o aviso chegar: a vencida ou cancelada há
   * pouco (`RECENTLY_CLOSED_MS`) e a estornada em qualquer idade (a contestação leva semanas). Só o
   * aprovado e o que ainda pode virar pago (`mayStillCharge`) interessam.
   */
  closed: Transaction[]
  /** Com dinheiro recebido e sem pedido (`isUnsettledMoney`): barram enquanto ele estiver com a loja. */
  held: Transaction[]
  /** Uma aberta que não se lê aqui, nova demais ou sendo liquidada: quem a julga é o `createAttempt`. */
  waiting?: Transaction
}

/**
 * As tentativas do carrinho que a conferência antes de cobrar olha. As abertas: o Pix com QR
 * mostrado em qualquer idade (pago há segundos, o webhook pode não ter chegado), o cartão com o
 * desafio do 3DS mostrado e as demais com mais de 2 min (`PREVIOUS_ATTEMPT_GRACE_MS`). As mais
 * novas ficam para o `createAttempt`. As encerradas e as com dinheiro sem pedido: ver `PreviousAttempts`. A mesma escolha no
 * `settlePreviousAttempts` e na rota `/checkout/anterior` (`checkPreviousAttempts`).
 */
export async function previousAttemptsOf(
  req: PayloadRequest,
  cartID: number | string,
): Promise<PreviousAttempts> {
  const all = await attemptsOf(req, cartID, [
    'pending',
    'processing',
    'failed',
    'cancelled',
    'expired',
    'refunded',
  ])
  const recent = Date.now() - RECENTLY_CLOSED_MS
  const pending = all.filter((tx) => tx.status === 'pending')
  const open = pending.filter((tx) => isOld(tx) || isPixShown(tx) || isChallengeShown(tx))
  return {
    open,
    closed: all.filter(
      (tx) =>
        (tx.status === 'refunded' ||
          ((tx.status === 'cancelled' || tx.status === 'expired') &&
            Date.parse(tx.updatedAt) >= recent)) &&
        answered(tx) &&
        !isUnsettledMoney(tx),
    ),
    held: all.filter(isUnsettledMoney),
    waiting: all.find(
      (tx) => tx.status === 'processing' || (pending.includes(tx) && !open.includes(tx)),
    ),
  }
}

/** Lê cada pagamento no MP uma vez só: a tentativa marcada pode ser também uma das abertas. */
type ReadPayment = (paymentId: string) => Promise<PaymentResponse>
function readOnce(client: MercadoPagoGateway): ReadPayment {
  const reads = new Map<string, Promise<PaymentResponse>>()
  return (paymentId) => {
    const read = reads.get(paymentId) ?? client.getPayment(paymentId)
    reads.set(paymentId, read)
    return read
  }
}

/**
 * Por quanto tempo a pergunta do pagamento anterior (`checkPreviousAttempts`) reaproveita a leitura
 * de uma encerrada que não cobra (P-1733): sem isso, até 30 leituras no MP a cada 10 s por carrinho.
 * A aprovação tardia dela aparece com até este atraso nessa pergunta; o "Gerar" e o "Pagar"
 * (`settlePreviousAttempts`) leem sempre de novo antes de cobrar. Por servidor, na memória.
 */
const CLOSED_READ_REUSE_MS = 5 * 60_000
/** O teto da memória: passado, sai a leitura mais antiga. */
const CLOSED_READS_KEPT = 1_000
const closedReads = new Map<string, { at: number; payment: PaymentResponse }>()

/**
 * A leitura de `readPayment`, com a das encerradas (`closedIDs`) reaproveitada: só a que respondeu
 * e não cobra (`NOT_CHARGING`) é guardada. A que falhou, a aprovada, a em análise e a desconhecida
 * são lidas de novo a cada vez: podem mudar o que a tela mostra.
 */
function reusingClosedReads(readPayment: ReadPayment, closedIDs: ReadonlySet<string>): ReadPayment {
  return async (paymentId) => {
    if (!closedIDs.has(paymentId)) return readPayment(paymentId)
    const kept = closedReads.get(paymentId)
    if (kept && Date.now() - kept.at < CLOSED_READ_REUSE_MS) return kept.payment
    const payment = await readPayment(paymentId)
    if (NOT_CHARGING.has(payment.status ?? '')) {
      closedReads.delete(paymentId)
      closedReads.set(paymentId, { at: Date.now(), payment })
      if (closedReads.size > CLOSED_READS_KEPT) {
        const oldest = closedReads.keys().next()
        if (!oldest.done) closedReads.delete(oldest.value)
      }
    }
    return payment
  }
}

/** Leituras no MP por lote: um carrinho com muitas encerradas não as solta todas juntas. */
const READS_AT_ONCE = 10

/**
 * A leitura no MP das tentativas com resposta (`paymentId`), juntas, em lotes de `READS_AT_ONCE`
 * (cada QR mostrado é uma ida ao MP): `results[i]` é a de `read[i]`. Só lê; quem chama aplica, uma
 * por vez.
 */
async function readAnswered(readPayment: ReadPayment, attempts: Transaction[]) {
  const read = attempts.filter(answered)
  const results: PromiseSettledResult<PaymentResponse>[] = []
  for (let i = 0; i < read.length; i += READS_AT_ONCE) {
    const batch = read.slice(i, i + READS_AT_ONCE)
    results.push(
      ...(await Promise.allSettled(batch.map((tx) => readPayment(tx.mercadopago!.paymentId!)))),
    )
  }
  return { read, results }
}

/**
 * A encerrada aqui que o MP tem em análise, ou numa situação que a loja não conhece: pode virar
 * paga (o Pix pago no último instante). Fora daqui, a aprovada, que é liquidada, e a pendente. O Pix
 * sem código que a loja fechou enquanto o MP ainda o gerava (a última leitura gravada), não:
 * ninguém o paga. A leitura sozinha não os separa: o Pix com o código já mostrado, pago e de
 * passagem por `processing`, poderia vir igual (`pixAwaitingCode`).
 */
async function mayStillCharge(
  req: PayloadRequest,
  tx: Transaction,
  p: PaymentResponse,
): Promise<boolean> {
  if (!undecided(p)) return false
  const generating =
    p.awaiting_code && (p.payment_method_id ?? tx.mercadopago?.paymentMethodId) === 'pix'
  const may = !generating || (await lastRead(req, tx.id)) !== 'in_process'
  // Sem isto, a cliente ficaria em "estamos conferindo" sem nada no log que diga por quê.
  if (may) {
    req.payload.logger.warn({
      msg: 'Tentativa encerrada aqui e ainda em análise no Mercado Pago: nada novo cobrado',
      transactionID: tx.id,
    })
  }
  return may
}

/**
 * Os pagamentos no MP de uma tentativa com dinheiro sem pedido: o do id gravado ou, sem ele
 * ("valor diferente" achado pela busca), todos os que a busca pela referência acha.
 */
async function paymentsOf(
  client: MercadoPagoGateway,
  read: ReadPayment,
  tx: Transaction,
): Promise<PaymentResponse[]> {
  const { paymentId, reference } = tx.mercadopago ?? {}
  if (paymentId) return [await read(paymentId)]
  if (!reference) return []
  const found = await client.searchPayments(reference, tx.createdAt)
  return Promise.all(found.map((p) => read(String(p.id))))
}

/** A leitura, no MP, das tentativas com dinheiro sem pedido. Só lê; `releasedOf` conclui e grava. */
const readHeld = (client: MercadoPagoGateway, read: ReadPayment, held: Transaction[]) =>
  Promise.allSettled(held.map((tx) => paymentsOf(client, read, tx)))

/**
 * Das tentativas com dinheiro sem pedido, as que o MP confirma fora da loja
 * (`allGaveBack`): só elas deixam o carrinho cobrar de novo. O resto barra: aprovada, estornada em
 * parte, contestação numa situação desconhecida, de outra tentativa, busca vazia e leitura ou
 * gravação que falhou (ao log, só com o id). Uma por vez, porque dividem a transação do `req`.
 */
async function releasedOf(
  req: PayloadRequest,
  held: Transaction[],
  results: PromiseSettledResult<PaymentResponse[]>[],
): Promise<Set<number>> {
  const released = new Set<number>()
  for (const [i, result] of results.entries()) {
    const tx = held[i]!
    if (result.status === 'rejected') {
      req.payload.logger.error({
        msg: 'Dinheiro sem pedido: falha ao ler no Mercado Pago se foi devolvido',
        transactionID: tx.id,
        ...safeErrorFields(result.reason),
      })
      continue
    }
    // Sem isto, a cliente ficaria presa depois do reembolso sem nada no log que diga por quê.
    if (result.value.length === 0 || !result.value.every((p) => sameReference(tx, p))) {
      req.payload.logger.error({
        msg: 'Dinheiro sem pedido: o Mercado Pago não confirma esta tentativa, nada novo cobrado',
        transactionID: tx.id,
      })
      continue
    }
    try {
      if (await confirmReleased(req, tx, result.value)) released.add(tx.id)
    } catch (error) {
      req.payload.logger.error({
        msg: 'Dinheiro sem pedido: falha ao gravar a leitura do Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }
  }
  return released
}

/** O MP recusou ou cancelou: nunca cobrou, e não cobra mais. */
const neverCharged = (p: PaymentResponse): boolean =>
  p.status === 'rejected' || p.status === 'cancelled'

/** O reembolso do valor inteiro dito por completo: a situação e o detalhe, sem a marca de parcial. */
const refundedWhole = (p: PaymentResponse): boolean =>
  p.status === 'refunded' && p.status_detail === REFUNDED_DETAIL && !p.partially_refunded

/** O pagamento único que não está com a loja: reembolsado, ou contestado numa situação conhecida. */
const gaveBack = (p: PaymentResponse): boolean =>
  (p.status === 'refunded' && !p.partially_refunded) ||
  (p.status === 'charged_back' && DISPUTE_DETAILS.includes(detailOf(p) ?? ''))

/**
 * Se nenhum dos pagamentos da tentativa deixou dinheiro com a loja. Com mais de um na mesma
 * referência, só o reembolso do valor inteiro libera, nunca a contestação; o recusado e o cancelado
 * não contam, nem liberam sozinhos (D-0089).
 */
const allGaveBack = (payments: PaymentResponse[]): boolean => {
  if (payments.length === 1) return gaveBack(payments[0]!)
  const charged = payments.filter((p) => !neverCharged(p))
  return charged.length > 0 && charged.every(refundedWhole)
}

/**
 * Se o MP confirma que o dinheiro da tentativa não está com a loja (`allGaveBack`). Grava o detalhe, e
 * fecha a pendente, para a tela, a conferência periódica e o `createAttempt` saberem
 * (`isReleasedMoney`), sem passar pelo `settlePayment`: ele avisaria o dono do reembolso que ele
 * mesmo fez. Da contestação ele é avisado, junto da gravação. Só por cima do que foi lido: se outra
 * leitura gravou no meio, não libera, e a próxima conferência decide. A que o MP voltou a aprovar: o
 * dono é avisado de novo (`markAttempt`).
 */
async function confirmReleased(
  req: PayloadRequest,
  tx: Transaction,
  payments: PaymentResponse[],
): Promise<boolean> {
  if (payments.length === 0 || !payments.every((p) => sameReference(tx, p))) return false
  const alertOwner = (msg: string, payment: PaymentResponse) =>
    req.payload.logger.error({ msg, transactionID: tx.id, paymentId: String(payment.id) })
  const approved = payments.find((p) => p.status === 'approved')
  if (approved) {
    const issue =
      tx.paymentIssue === ATTEMPT_ISSUES.amountMismatch
        ? ATTEMPT_ISSUES.amountMismatch
        : ATTEMPT_ISSUES.approvedWithoutOrder
    if (await markAttempt(req, tx, approved, issue, moneyAlertOf(issue, approved))) {
      alertOwner(APPROVED_WITHOUT_ORDER, approved)
    }
    return false
  }
  if (!allGaveBack(payments)) return false
  const dispute = payments.find((p) => p.status === 'charged_back')
  const stored = tx.mercadopago?.statusDetail
  const read = dispute ?? payments.find((p) => !neverCharged(p))!
  const detail = detailOf(read)
  const closes = tx.status === 'pending'
  // Sem o detalhe, a contestação já gravada fica como está.
  const known = !!dispute && read.status_detail == null && DISPUTE_DETAILS.includes(stored ?? '')
  if (!closes && (stored === detail || known)) return true
  const confirmed = await inTransaction(req, async () => {
    const written = await writeAttempt(
      req,
      {
        and: [
          { id: { equals: tx.id } },
          { status: { equals: tx.status } },
          { 'mercadopago.statusDetail': stored ? { equals: stored } : { exists: false } },
        ],
      },
      { ...(closes ? { status: 'refunded' } : {}), mercadopago: { statusDetail: detail } },
      read.status,
    )
    if (written && dispute) {
      await queueOwnerAlert(req, {
        kind: 'estorno-sem-pedido',
        transaction: tx.id,
        payment: String(dispute.id),
      })
    }
    return !!written
  })
  if (confirmed && dispute) alertOwner(ISSUE_WITHOUT_ORDER, dispute)
  return confirmed
}

/** A tentativa com dinheiro sem pedido e sem o id gravado: os pagamentos dela, só a busca acha. */
const isHeldWithoutId = (tx: Transaction): boolean => isUnsettledMoney(tx) && !answered(tx)

/**
 * O que os pagamentos lidos de uma tentativa com dinheiro sem pedido e sem o id gravado dizem dela, todos
 * juntos: nenhum mais com a loja, ela é liberada (`confirmReleased`). Senão, a marca e o detalhe ficam, e
 * com eles o alerta do painel e o bloqueio do QR; da contestação de um deles o dono é avisado uma vez.
 */
export async function concludeHeld(
  req: PayloadRequest,
  tx: Transaction,
  payments: PaymentResponse[],
): Promise<void> {
  if (!isHeldWithoutId(tx) || (await confirmReleased(req, tx, payments))) return
  for (const p of payments) {
    if (p.status === 'charged_back' && sameReference(tx, p) && !amountMatches(tx, p)) {
      await alertDispute(req, tx, p)
    }
  }
}

/**
 * A contestação de outro pagamento da mesma compra (P-2080, C5): o aviso ao dono, com o texto dele e o
 * valor daquele pagamento, um por pagamento. Vale com a compra paga ou não.
 */
async function alertDispute(req: PayloadRequest, tx: Transaction, p: PaymentResponse) {
  const payment = String(p.id)
  const reais = p.total_paid_amount ?? p.transaction_amount
  const paid = typeof reais === 'number' ? Math.round(reais * 100) : undefined
  const first = await inTransaction(req, async () => {
    if (!(await firstInWindow(req, 'paymentAlert', `contestado:${payment}`))) return false
    await queueOwnerAlert(req, {
      kind: 'contestacao-outro-pagamento',
      transaction: tx.id,
      payment,
      ...(paid === undefined ? {} : { paid }),
    })
    return true
  })
  if (first) {
    req.payload.logger.error({
      msg: ISSUE_WITHOUT_ORDER,
      transactionID: tx.id,
      paymentId: payment,
    })
  }
}

/**
 * O reembolso ou a contestação de um pagamento que não é o gravado na tentativa da referência dele: a
 * compra tem mais de um, e o alerta do painel só sai com todos resolvidos. Lê todos no MP. A falha
 * da leitura sobe: o MP reenvia o aviso, e a marca fica.
 */
export async function confirmHeldRefund(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  payment: PaymentResponse,
): Promise<void> {
  const reference = payment.external_reference
  if (!reference || (payment.status !== 'refunded' && payment.status !== 'charged_back')) return
  const { docs } = await req.payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [
        { 'mercadopago.reference': { equals: reference } },
        { paymentMethod: { equals: 'mercadopago' } },
        {
          paymentIssue: {
            in: [ATTEMPT_ISSUES.amountMismatch, ATTEMPT_ISSUES.approvedWithoutOrder],
          },
        },
      ],
    },
    overrideAccess: true,
    req,
  })
  const tx = docs[0]
  if (!tx) return
  if (tx.status === 'succeeded') return clearExtraMoney(req, client, tx)
  if (isHeldWithoutId(tx)) {
    await concludeHeld(req, tx, await paymentsOf(client, (id) => client.getPayment(id), tx))
  }
}

/**
 * A tentativa paga que ainda tem a marca "valor diferente" de outro pagamento da mesma compra: a marca, e
 * com ela o alerta do painel, só sai quando o MP diz que todos os outros voltaram inteiros.
 */
export async function clearExtraMoney(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
): Promise<void> {
  const { paymentId, reference } = tx.mercadopago ?? {}
  if (tx.paymentIssue !== ATTEMPT_ISSUES.amountMismatch || !paymentId || !reference) return
  const found = await client.searchPayments(reference, tx.createdAt)
  const others = await Promise.all(
    found.filter((p) => String(p.id) !== paymentId).map((p) => client.getPayment(String(p.id))),
  )
  const extra = others.filter((p) => !neverCharged(p))
  if (extra.length === 0) return
  // A compra está paga, e um dos outros pagamentos dela foi contestado: o dono fica sabendo (C5).
  for (const p of extra) {
    if (p.status === 'charged_back' && sameReference(tx, p)) await alertDispute(req, tx, p)
  }
  if (!extra.every((p) => sameReference(tx, p) && refundedWhole(p))) return
  await writeAttempt(
    req,
    {
      and: [
        { id: { equals: tx.id } },
        { status: { equals: 'succeeded' } },
        { paymentIssue: { equals: ATTEMPT_ISSUES.amountMismatch } },
      ],
    },
    // Sem a situação: não é uma leitura do pagamento desta tentativa (`lastRead`).
    { paymentIssue: null },
  )
}

/**
 * Os aprovados que a busca pela referência da tentativa `tx` achou (webhook perdido): cada um lido
 * no MP (a busca só aponta, nunca liquida) e aplicado pelo `settlePayment`, como o webhook faria.
 * Cada um com a sua falha: a de um não esconde o pedido que outro criou. `ordered`: algum virou
 * pedido agora; `failed`: algum não pôde ser lido ou aplicado (vai ao log, só com ids);
 * `unsettled`: algum aprovado ficou sem pedido aqui (`approvedWithoutOrder`).
 */
async function settleFound(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  approved: PaymentSearchResult[],
): Promise<{ ordered: boolean; failed: boolean; unsettled: boolean }> {
  let ordered = false
  let failed = false
  let unsettled = false
  for (const p of approved) {
    const paymentId = String(p.id)
    try {
      const payment = await client.getPayment(paymentId)
      const applied = await settlePayment(req, payment)
      ordered ||= applied === 'order-created'
      unsettled ||= approvedWithoutOrder(payment, applied)
    } catch (error) {
      failed = true
      req.payload.logger.error({
        msg: 'Falha ao aplicar o pagamento aprovado achado pela referência',
        transactionID: tx.id,
        paymentId,
        ...safeErrorFields(error),
      })
    }
  }
  return { ordered, failed, unsettled }
}

/** Os Pix pendentes que a busca pela referência achou (a resposta da criação se perdeu, P-1127). */
const pendingPixFound = (found: PaymentSearchResult[]) =>
  found.filter((p) => p.status === 'pending' && p.payment_method_id === 'pix')

/**
 * Lê no MP o Pix pendente que só a busca achou (a busca só aponta) e confirma que é o desta
 * tentativa, ainda pendente: devolve a leitura, que o "Pagar" cancela. Senão (a leitura falhou,
 * aponta outra referência ou já não está pendente), vai ao log só com ids e devolve `undefined`:
 * o "Pagar" recusa (503) e a rota `/checkout/anterior` responde `conferindo`. A mesma regra nos 2.
 */
async function readFoundPix(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  tx: Transaction,
  p: PaymentSearchResult,
): Promise<PaymentResponse | undefined> {
  const paymentId = String(p.id)
  let read: PaymentResponse
  try {
    read = await client.getPayment(paymentId)
  } catch (error) {
    req.payload.logger.error({
      msg: 'Falha ao ler o Pix achado pela referência',
      transactionID: tx.id,
      ...safeErrorFields(error),
    })
    return undefined
  }
  if (sameReference(tx, read) && read.status === 'pending') return read
  req.payload.logger.error({
    msg: 'Pix achado pela referência não cancelado: a leitura não confirma o pendente desta tentativa',
    transactionID: tx.id,
    paymentId,
  })
  return undefined
}

/** O que a rota `/checkout/anterior` responde (P-1112). */
export type PreviousCheck = 'comprado' | 'conferindo' | 'livre'

/**
 * A conferência das tentativas anteriores (`previousAttemptsOf`) que não cobra nem cancela, para a rota
 * `/checkout/anterior` (P-1112, opção 1 do dono): a mesma leitura do `settlePreviousAttempts`
 * (`readAnswered`; sem resposta, a busca pela referência). Grava só o aprovado, pelo `settlePayment`
 * (o mesmo caminho do webhook: nenhum caminho novo de criar pedido), e o que o MP confirma do
 * dinheiro sem pedido (`releasedOf`); o resto fica para o próximo "Pagar". Responde:
 * - `comprado`: um aprovado virou pedido agora (o carrinho foi comprado);
 * - `conferindo`: ainda há tentativa desta compra que pode cobrar (em análise, cartão pendente sem
 *   o desafio do 3DS aberto, achada pela busca ainda cobrando) ou dinheiro recebido sem pedido aqui
 *   (`approvedWithoutOrder`, ou a tentativa marcada que o MP não confirma fora da loja, `allGaveBack`:
 *   o "Pagar" daria o mesmo 503), ou encerradas demais para ler (`MAX_CLOSED_READS`);
 *   Na dúvida também `conferindo` (leitura ou busca que falhou, aprovado que não foi aplicado,
 *   aprovado achado pela busca que não pôde ser lido ou aplicado, leitura que não confirma a
 *   tentativa e ainda pode cobrar, Pix pendente achado só pela busca cuja leitura falhou ou não o
 *   confirma pendente desta tentativa, `readFoundPix`, tentativa sem referência): são os casos em
 *   que o "Pagar" devolve o mesmo 503, e `livre` diria "não foi concluído" e mandaria a cliente a
 *   uma volta sem fim. A tela segue perguntando; a falha passageira some na próxima.
 * - `livre`: o resto. O Pix pendente (também o achado só pela busca, lido e confirmado) e o desafio
 *   do 3DS aberto, o "Pagar" cancela antes de cobrar; o Pix sendo gerado tem a recusa dele.
 * As falhas vão ao log só com ids.
 */
export async function checkPreviousAttempts(
  req: PayloadRequest,
  client: MercadoPagoGateway,
  { open: attempts, closed, held }: PreviousAttempts,
): Promise<PreviousCheck> {
  let purchased = false
  const readPayment = readOnce(client)
  // Só as encerradas: as abertas e as com dinheiro sem pedido (`held`) são lidas a cada vez.
  const closedIDs = new Set(closed.flatMap((tx) => tx.mercadopago?.paymentId ?? []))
  for (const tx of held) closedIDs.delete(tx.mercadopago?.paymentId ?? '')
  const [{ read, results }, heldResults] = await Promise.all([
    readAnswered(
      reusingClosedReads(readPayment, closedIDs),
      tooManyClosed(closed) ? attempts : [...attempts, ...closed],
    ),
    readHeld(client, readPayment, held),
  ])
  let waiting =
    (await releasedOf(req, held, heldResults)).size < held.length || tooManyClosed(closed)
  for (const [i, r] of results.entries()) {
    const tx = read[i]!
    if (r.status !== 'fulfilled') {
      req.payload.logger.warn({
        msg: 'Pagamento anterior: falha ao ler a tentativa no Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(r.reason),
      })
      waiting = true
      continue
    }
    const payment = r.value
    if (payment.status === 'approved') {
      try {
        const applied = await settlePayment(req, payment)
        purchased ||= applied === 'order-created'
        waiting ||= approvedWithoutOrder(payment, applied)
      } catch (error) {
        req.payload.logger.error({
          msg: 'Pagamento anterior: falha ao aplicar o aprovado lido no Mercado Pago',
          transactionID: tx.id,
          ...safeErrorFields(error),
        })
        waiting = true
      }
      continue
    }
    // Encerrada: fora o aprovado, só o que ainda pode virar pago interessa.
    if (tx.status !== 'pending') {
      try {
        waiting ||= await orUnconfirmed(req, tx, () => mayStillCharge(req, tx, payment))
      } catch {
        // O banco falhou, e já foi ao log com o id: na dúvida, espera, e as outras seguem.
        waiting = true
      }
      continue
    }
    // A leitura que não confirma esta tentativa e ainda pode cobrar: o "Pagar" a recusa (503).
    waiting ||= unconfirmedRead(tx, payment)
    waiting ||=
      sameReference(tx, payment) &&
      charging(payment) &&
      !challengeOpen(payment) &&
      !releasedCard(tx) &&
      !pixAwaitingCode(payment, tx.mercadopago)
  }
  for (const tx of attempts.filter((tx) => !answered(tx))) {
    const reference = tx.mercadopago?.reference
    // Sem referência, o "Pagar" a recusa sempre (503): nada a liberar.
    if (!reference) {
      waiting = true
      continue
    }
    let found: PaymentSearchResult[]
    try {
      found = await client.searchPayments(reference, tx.createdAt)
    } catch (error) {
      req.payload.logger.warn({
        msg: 'Pagamento anterior: falha ao buscar a tentativa no Mercado Pago',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
      waiting = true
      continue
    }
    const approved = found.filter((p) => p.status === 'approved')
    if (approved.length) {
      // O aprovado que não pôde ser lido ou aplicado (`failed`): o "Pagar" dá 503.
      const { ordered, failed, unsettled } = await settleFound(req, client, tx, approved)
      purchased ||= ordered
      waiting ||= unsettled || failed
      continue
    }
    // Ainda cobrando: espera; só o Pix desta tentativa sendo gerado tem a recusa dele (409).
    const ongoingFound = found.filter(charging)
    if (ongoingFound.length) {
      waiting ||= ongoingFound.some((p) => !pixAwaitingCode(p, tx.mercadopago))
      continue
    }
    // O Pix pendente que só a busca achou: o "Pagar" o lê antes de cancelar (`readFoundPix`), e a
    // leitura que não o confirma dá 503. Confirmado, o "Pagar" o cancela: `livre`. Nada é
    // cancelado aqui.
    for (const p of pendingPixFound(found)) {
      if (!(await readFoundPix(req, client, tx, p))) {
        waiting = true
        break
      }
    }
  }
  if (purchased) return 'comprado'
  return waiting ? 'conferindo' : 'livre'
}

/** O que o `settlePreviousAttempts` resolveu, para o `createAttempt` conferir com o carrinho travado. */
export type SettledAttempts = {
  /** As abertas que ele olhou. */
  settled: ReadonlySet<number>
  /** As com dinheiro sem pedido que o MP confirmou agora fora da loja (`releasedOf`). */
  released: ReadonlySet<number>
  /**
   * Uma tentativa aberta do carrinho, de preferência a que só o `createAttempt` julga (`waiting`): se
   * ele falhar, "estamos conferindo". Sem nenhuma, não há o que conferir.
   */
  earlier?: Transaction
}

/**
 * Antes de cobrar de novo o mesmo carrinho, resolve no MP as tentativas
 * `pending`: Pix com QR mostrado em qualquer idade (pago há segundos, o webhook
 * pode não ter chegado) e as demais com mais de 2 min. Com `paymentId` (cartão
 * sem notícia do webhook ou Pix com QR mostrado) → lê os pagamentos no MP
 * juntos (em lotes de `READS_AT_ONCE`) e aplica um por um como o webhook faria (aprovado vira pedido,
 * recusado fecha; leitura que falhou → 503 depois de aplicar as outras, ou 409
 * se uma delas virou pedido, e aí os outros Pix pendentes do carrinho são
 * cancelados "se der"; aprovado que não virou pedido, `approvedWithoutOrder` →
 * 503 sem criar a tentativa nem cancelar os outros Pix, ou o mesmo 409 se outro
 * virou pedido); Pix ainda pendente → cancelado no MP (`cancelPix`) antes
 * do novo: o válido tem de cancelar (senão 503), o vencido só "se der"; aprovado
 * no meio do cancelamento → 409 "já comprado" só se virou pedido, senão 503. Sem
 * resposta do MP → busca pela referência: aprovado lá é lido e aplicado do mesmo
 * jeito, cada um com a sua falha (algum virou pedido → 409 "já comprado"; nenhum
 * virou e houve falha → 503); sem cobrança lá ela fecha (`failed`). Na dúvida,
 * não cobra: 409 ou 503.
 * As mais novas ficam para o `createAttempt` decidir (`waiting`). O banco falhou ao listar, conferir
 * ou fechar uma delas: 503, com o id no log, depois de aplicar as outras leituras (`orUnconfirmed`).
 * Dinheiro recebido sem pedido barra tudo (503, sem cancelar os outros Pix): a tentativa marcada
 * que o MP não confirma fora da loja (`releasedOf`), e a encerrada que o MP aprovou e o aviso dele
 * ainda não trouxe (lida aqui, ganha a marca e avisa o dono) ou que ainda pode virar paga, e
 * encerradas demais para ler (`MAX_CLOSED_READS`). As leituras começam juntas: não somam espera.
 */
export async function settlePreviousAttempts(
  req: PayloadRequest,
  cartID: number | string,
  client: MercadoPagoGateway,
  method: 'pix' | 'card',
): Promise<SettledAttempts> {
  const listed = await previousAttemptsOf(req, cartID).catch((error: unknown) => {
    // Sem a lista não se sabe se há pagamento a conferir: na dúvida, "estamos conferindo". Se não
    // houver, a rota `/checkout/anterior` libera a tela.
    req.payload.logger.error({
      msg: 'Falha ao listar as tentativas anteriores do carrinho',
      cartID,
      ...safeErrorFields(error),
    })
    throw unconfirmedPrevious()
  })
  const { open: attempts, closed, held, waiting } = listed
  const tooMany = tooManyClosed(closed)
  if (tooMany) {
    req.payload.logger.error({
      msg: 'Tentativas encerradas demais no carrinho: não lidas, nada cobrado',
      cartID,
      closed: closed.length,
    })
  }
  // Tudo o que foi lido é aplicado mesmo que outra leitura tenha falhado: um Pix pago
  // vira pedido agora, e aí "já comprado" é a resposta certa, não 503.
  const readPayment = readOnce(client)
  const [{ read, results }, recent, heldResults] = await Promise.all([
    readAnswered(readPayment, attempts),
    readAnswered(readPayment, tooMany ? [] : closed),
    readHeld(client, readPayment, held),
  ])
  const released = await releasedOf(req, held, heldResults)
  let bought: Transaction | undefined
  let unsettled = tooMany || released.size < held.length
  // A falha do banco numa leitura não para as outras: ela já foi ao log e conta como não resolvida.
  const applyRead = async <T>(tx: Transaction, step: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await orUnconfirmed(req, tx, step)
    } catch {
      unsettled = true
      return undefined
    }
  }
  // Pix pago com webhook perdido vira pedido aqui; o createAttempt então recusa (409).
  for (const [i, r] of results.entries()) {
    if (r.status !== 'fulfilled') continue
    const tx = read[i]!
    const result = await applyRead(tx, () => settlePayment(req, r.value))
    if (result === 'order-created') bought ??= tx
    if (result) unsettled ||= approvedWithoutOrder(r.value, result)
  }
  // Da encerrada, só o aprovado e o que ainda pode virar pago: a pendente no MP não se cancela por
  // aqui, e o reembolso e a contestação ficam para o aviso do MP e a conferência periódica.
  for (const [i, r] of recent.results.entries()) {
    if (r.status !== 'fulfilled') continue
    const tx = recent.read[i]!
    if (r.value.status !== 'approved') {
      if (await applyRead(tx, () => mayStillCharge(req, tx, r.value))) unsettled = true
      continue
    }
    const result = await applyRead(tx, () => settlePayment(req, r.value))
    if (result) unsettled ||= approvedWithoutOrder(r.value, result)
  }
  // Pix com QR mostrado que o MP ainda tem como pendente (válido ou vencido). Só o da
  // própria transação: o de outra compra nunca é cancelado por aqui.
  const openPix = results.flatMap((r, i) => {
    const tx = read[i]!
    if (r.status !== 'fulfilled' || !isPixShown(tx) || r.value.status !== 'pending') return []
    if (sameReference(tx, r.value)) return [{ tx, payment: r.value }]
    req.payload.logger.error({
      msg: 'Pix anterior não cancelado: o pagamento do MP aponta para outra transação',
      transactionID: tx.id,
      paymentId: tx.mercadopago!.paymentId,
    })
    return []
  })
  // Pix pago com webhook perdido: o carrinho foi comprado agora.
  if (bought) {
    await refusePurchased(
      req,
      cartID,
      client,
      bought,
      openPix.map((open) => open.tx),
    )
  }
  for (const group of [{ read, results }, recent]) {
    const failed = group.results.findIndex((r) => r.status === 'rejected')
    if (failed !== -1) {
      unconfirmed(
        req,
        'Falha ao ler a tentativa anterior no Mercado Pago',
        group.read[failed]!,
        (group.results[failed] as PromiseRejectedResult).reason,
      )
    }
  }
  // Pix ou cartão aprovado no MP e sem pedido aqui: a tentativa nova é recusada, sem "já
  // comprado" e sem cancelar os outros Pix abertos (pago um deles, ele vira o pedido do
  // carrinho). Até o MP confirmar que o dinheiro saiu da loja,
  // toda tentativa nova deste carrinho recebe o mesmo 503. É o lado seguro (na dúvida, não
  // cobra), e o aviso ao dono diz como liberar.
  if (unsettled) throw unconfirmedPrevious()
  // A leitura que não confirma a referência nunca conta como resolvida: a tentativa entraria no
  // conjunto devolvido, e o `createAttempt` deixaria passar um 2º Pix pagável (P-1106).
  const unconfirmedAt = results.findIndex(
    (r, i) => r.status === 'fulfilled' && unconfirmedRead(read[i]!, r.value),
  )
  if (unconfirmedAt >= 0) {
    const tx = read[unconfirmedAt]!
    req.payload.logger.error({
      msg: 'Tentativa anterior não confirmada: o pagamento do MP não traz a referência dela',
      transactionID: tx.id,
      paymentId: tx.mercadopago!.paymentId,
    })
    throw unconfirmedPrevious()
  }
  // Pix ou cartão em análise no MP (`in_review`; no sandbox, o Pix pago no instante do
  // cancelamento), ou numa situação que a loja não conhece: pode virar pago. É espera: "sendo
  // confirmado", nada novo cobrado. O Pix desta compra sendo gerado (sem código ainda) também é
  // espera, com o texto dele; a análise pesa mais (pode virar pago).
  const ongoingAt = (generating: boolean) =>
    results.findIndex(
      (r, i) =>
        r.status === 'fulfilled' &&
        undecided(r.value) &&
        sameReference(read[i]!, r.value) &&
        !releasedCard(read[i]!) &&
        pixAwaitingCode(r.value, read[i]!.mercadopago) === generating,
    )
  const reviewing = ongoingAt(false)
  if (reviewing >= 0) throw confirming(read[reviewing]!.mercadopago?.reference)
  const generating = ongoingAt(true)
  if (generating >= 0) throw pixGenerating(read[generating]!.mercadopago?.reference)
  // Cartão com o desafio do 3DS ainda aberto no MP: a cliente desistiu dele (outro cartão ou o
  // Pix). Cancelado antes de cobrar de novo; sem isso, o "sendo confirmado" a seguraria por até
  // 40 min. Só o da própria transação.
  const openChallenges = results.flatMap((r, i) => {
    const tx = read[i]!
    if (r.status !== 'fulfilled' || !isCard(tx) || !challengeOpen(r.value)) return []
    return sameReference(tx, r.value) ? [tx] : []
  })
  for (const tx of openChallenges) {
    const result = await orUnconfirmed(req, tx, () => cancelOpenCard(req, client, tx))
    // Concluído no banco no meio e aprovado: virou pedido → "já comprado", com os Pix abertos
    // cancelados (como o Pix pago no meio); sem pedido aqui, dinheiro recebido sem pedido, nada
    // novo por cima. Os outros fins seguem: em análise → "sendo confirmado" pelo `createAttempt`
    // (cartão pendente); fechado → o novo segue.
    if (result === 'paid') {
      await refusePurchased(
        req,
        cartID,
        client,
        tx,
        openPix.map((open) => open.tx),
      )
    }
    if (result === 'unsettled') throw unconfirmedPrevious()
    if (result === 'open') {
      throw new PaymentError(SWITCH_FAILED, 503, { code: 'desafio_cancelamento' })
    }
  }
  // Nunca dois Pix pagáveis: o válido é cancelado antes de criar o novo (não cancelou →
  // 503 `pix_cancelamento`, nada criado). Vencido: o MP recomenda cancelar, mas ninguém
  // o paga mais; não cancelou → segue.
  for (const [i, { tx, payment }] of openPix.entries()) {
    const result = await orUnconfirmed(req, tx, () => cancelPix(req, client, tx, payment))
    // Pago entre a leitura e o cancelamento: o carrinho foi comprado agora, e os Pix que
    // faltam não podem ficar pagáveis.
    if (result === 'paid') {
      await refusePurchased(
        req,
        cartID,
        client,
        tx,
        openPix.slice(i + 1).map((open) => open.tx),
      )
    }
    // Aprovado no MP e sem pedido aqui é dinheiro recebido sem pedido: nem "já comprado"
    // (o carrinho não foi comprado) nem cobrança nova por cima.
    if (result === 'unsettled') throw unconfirmedPrevious()
    // Em análise no cancelamento: pode virar pago, vencido ou não. Espera.
    if (result === 'reviewing' || result === 'unknown') throw confirming(tx.mercadopago?.reference)
    // Voltou a ser gerado no meio (o MP refez o código): espera, como na leitura.
    if (result === 'generating') throw pixGenerating(tx.mercadopago?.reference)
    if (result === 'open' && !pixExpired(payment)) {
      // A fila tenta de novo cancelar só ele, mesmo que a cliente desista.
      await discardLater(req, cartID, tx)
      throw new PaymentError(method === 'pix' ? NEW_CODE_FAILED : SWITCH_FAILED, 503, {
        code: 'pix_cancelamento',
      })
    }
  }

  for (const tx of attempts.filter((tx) => !answered(tx))) {
    const reference = tx.mercadopago?.reference
    // Sem referência a busca traria pagamentos de outras compras: não dá para confirmar.
    if (!reference) throw unconfirmedPrevious()
    let found
    try {
      found = await client.searchPayments(reference, tx.createdAt)
    } catch (error) {
      unconfirmed(req, 'Falha ao buscar a tentativa anterior no Mercado Pago', tx, error)
    }
    // Aprovado com webhook perdido: lido e aplicado (`settleFound`).
    const approved = found.filter((p) => p.status === 'approved')
    if (approved.length) {
      const { ordered, failed, unsettled } = await settleFound(req, client, tx, approved)
      if (ordered) throw await orUnconfirmed(req, tx, () => purchasedOrChanged(req, cartID))
      if (failed || unsettled) throw unconfirmedPrevious()
      // Nenhum pedido criado aqui e nenhuma falha: o createAttempt recusa pelo estado atual.
      continue
    }
    // Só o Pix desta tentativa sendo gerado (sem código ainda): espera, com o texto dele.
    const ongoingFound = found.filter(charging)
    if (ongoingFound.length) {
      throw ongoingFound.every((p) => pixAwaitingCode(p, tx.mercadopago))
        ? pixGenerating(reference)
        : confirming(reference)
    }
    // Pix pendente que o cliente nunca viu (a resposta da criação se perdeu): cancelado no MP
    // antes de fechar a tentativa (P-1127). A busca só aponta: ele é lido antes, e só o da
    // própria tentativa (mesma referência), ainda pendente, é cancelado; senão, ou com a
    // leitura falhando, 503 (na dúvida, não cobra). A resposta é aplicada como o webhook (o
    // `settlePayment` grava o id na tentativa e a fecha como cancelada). Pago no instante: vira
    // o pedido, o laço segue cancelando os outros, e o `createAttempt` responde "já comprado".
    // Aprovado sem pedido → 503; em análise → espera. Não cancelou: vai ao log (`cancelPix`) e
    // a tentativa fecha mesmo assim, porque ninguém tem o QR dele; se for pago, o webhook ainda
    // aceita a tentativa fechada.
    for (const p of pendingPixFound(found)) {
      const read = await readFoundPix(req, client, tx, p)
      if (!read) throw unconfirmedPrevious()
      const unseen = { ...tx, mercadopago: { ...tx.mercadopago, paymentId: String(p.id) } }
      const result = await orUnconfirmed(req, tx, () => cancelPix(req, client, unseen, read))
      if (result === 'unsettled') throw unconfirmedPrevious()
      if (result === 'reviewing' || result === 'unknown') throw confirming(reference)
      if (result === 'generating') throw pixGenerating(reference)
    }
    // Troca atômica: se o webhook chegou antes, não fecha; o createAttempt decide pelo
    // estado atual (succeeded → "já comprado", processing → "sendo confirmado"). Busca vazia
    // depois da espera: fechada sem o MP ter dito nada, com o motivo próprio e o alerta
    // (`closeNotFound`; decisões do dono de 05 e 07/12/2026); senão, pagamentos que não
    // cobram: fechada como não cobrada.
    await orUnconfirmed(req, tx, () =>
      found.length === 0
        ? closeNotFound(req, tx.id, 'novo pagamento')
        : updatePending(req, tx.id, { status: 'failed' }),
    )
  }
  return {
    settled: new Set(attempts.map((tx) => tx.id)),
    released,
    earlier: waiting ?? attempts[0],
  }
}
