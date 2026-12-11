import { createLocalReq, type Payload } from 'payload'

import { refusalKindOf } from '@/lib/checkout/cardMessages'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { NOT_CHARGING } from '@/lib/checkout/notCharging'
import { saoPauloDayKey } from '@/lib/locale'
import { idOf } from '@/lib/product/stock'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { addBusinessDays } from '@/lib/shipping/deliveryDate'
import type {
  MercadoPagoGateway,
  PaymentResponse,
  PaymentSearchResult,
} from '@/payments/mercadopago/client'
import { sourceContext } from '@/payments/mercadopago/history'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { queuedPaymentWork } from '@/payments/jobs/queued'
import {
  closeNotFound,
  NOT_FOUND_IN_MP,
  pixExpired,
  PREVIOUS_ATTEMPT_GRACE_MS,
  sameReference,
  settlePayment,
} from '@/payments/mercadopago/settle'
import type { Order, Transaction } from '@/payload-types'

/**
 * Estado da compra pela referência da tentativa (spec do checkout, Servidor 7): lido
 * da transação e do pedido. Tentativa `pending` sem notícia do webhook há mais de
 * 10 s → lê o pagamento no MP e o aplica como o webhook (`settlePayment`), no máximo
 * 1 vez a cada 10 s por referência. Sem `paymentId` (a resposta do MP à criação não
 * foi gravada), os pagamentos são buscados no MP pela referência e aplicados um a um,
 * por estado de cobrança (os aprovados, os que ainda podem cobrar, os que não cobram);
 * depois de uma falha, só os aprovados. Busca vazia depois da espera do servidor
 * (`PREVIOUS_ATTEMPT_GRACE_MS`) fecha a tentativa como não cobrada, com o motivo próprio
 * (`sem_cobranca`, nunca "recusado") e o alerta. O Pix lido fica junto da última leitura (QR e
 * validade, que só o MP tem) até a próxima.
 */

/** Espera pelo webhook antes de ler o MP, e intervalo mínimo entre leituras. */
const READ_INTERVAL_MS = 10_000

/** O QR lido no MP: o código, a imagem e a validade (o resto vem da tentativa). */
type PixRead = Pick<NonNullable<CheckoutStatus['pix']>, 'qrCode' | 'qrCodeBase64' | 'expiresAt'>

type LastRead = { at: number; pix?: PixRead; expired?: boolean }

export type StatusDeps = { gateway: () => MercadoPagoGateway; now: () => number }

/**
 * Leitor do estado com a sua própria janela de leituras (memória do processo).
 * Devolve `null` para referência sem tentativa.
 */
export function checkoutStatusReader({ gateway, now }: StatusDeps) {
  const lastRead = new Map<string, LastRead>()
  return async (payload: Payload, reference: string): Promise<CheckoutStatus | null> => {
    let tx = await findAttempt(payload, reference)
    if (!tx) return null
    const at = now()
    // Leituras com mais de 10 s não seguram nada: saem (o mapa não cresce sem fim).
    for (const [ref, last] of lastRead) if (at - last.at >= READ_INTERVAL_MS) lastRead.delete(ref)

    const paymentId = tx.mercadopago?.paymentId
    if (
      tx.status === 'pending' &&
      at - Date.parse(tx.createdAt) > READ_INTERVAL_MS &&
      !lastRead.has(reference)
    ) {
      // Marca antes de ler: outra consulta ao mesmo tempo não lê de novo.
      const last: LastRead = { at }
      lastRead.set(reference, last)
      try {
        const mp = gateway()
        const req = await createLocalReq({ context: sourceContext('estado') }, payload)
        // Pedido novo (a fila cancela os outros Pix do carrinho) ou aviso ao dono: adianta a fila
        // depois da resposta.
        const settle = async (payment: PaymentResponse) => {
          await settlePayment(req, payment)
          if (queuedPaymentWork(req)) kickPaymentQueue(payload)
        }
        if (paymentId) {
          const payment = await mp.getPayment(paymentId)
          await settle(payment)
          if (sameReference(tx, payment)) Object.assign(last, pixOf(payment, at))
        } else {
          // Sem resposta do MP gravada (cartão cobrado lá e não registrado aqui, webhook
          // perdido): a busca só aponta os pagamentos da referência; cada um é lido e
          // aplicado, e o `settlePayment` grava o `paymentId` do 1º que tem o valor certo.
          // Por isso vão por estado de cobrança: um recusado não fica com a tentativa de
          // um pagamento aprovado ou que o MP ainda pode aprovar.
          let failed = false
          const results = await mp.searchPayments(reference, tx.createdAt)
          // Nada no MP depois da espera do servidor (a mesma do novo pagamento): a tentativa
          // nunca chegou lá; fecha como não cobrada, com o alerta (decisão do dono, 07/12/2026:
          // a tela não espera para sempre). Antes dela, o pagamento pode ainda estar chegando.
          if (results.length === 0 && at - Date.parse(tx.createdAt) >= PREVIOUS_ATTEMPT_GRACE_MS) {
            try {
              await closeNotFound(req, tx.id, 'estado da compra')
            } catch (error) {
              payload.logger.error({
                msg: 'Estado da compra: falha ao fechar a tentativa sem cobrança',
                transactionID: tx.id,
                ...safeErrorFields(error),
              })
            }
          }
          for (const found of byChargeState(results)) {
            // Cada achado com a sua falha: a de um não impede os aprovados de serem aplicados.
            // Os outros param na 1ª falha: o pagamento que falhou pode ser o desta tentativa,
            // e um recusado aplicado depois ficaria com ela (`paymentId` gravado, tentativa
            // fechada), deixando um aprovado sem pedido. A consulta seguinte tenta de novo.
            if (failed && found.status !== 'approved') break
            try {
              await settle(await mp.getPayment(String(found.id)))
            } catch (error) {
              failed = true
              payload.logger.error({
                msg: 'Estado da compra: falha ao aplicar o pagamento achado pela referência',
                transactionID: tx.id,
                paymentId: String(found.id),
                ...safeErrorFields(error),
              })
            }
          }
        }
        tx = (await findAttempt(payload, reference)) ?? tx
      } catch (error) {
        // MP fora ou sem Access Token: vale o que o banco tem. Só o nome e o código do erro no log.
        payload.logger.error({
          msg: 'Estado da compra: falha ao ler o pagamento no Mercado Pago',
          transactionID: tx.id,
          ...safeErrorFields(error),
        })
      }
    }
    return statusOf(payload, tx, lastRead.get(reference))
  }
}

/** 0: aprovado; 1: ainda pode cobrar (em análise, pendente, autorizado, desconhecido); 2: não cobra. */
const chargeRank = ({ status }: PaymentSearchResult): number =>
  status === 'approved' ? 0 : NOT_CHARGING.has(status ?? '') ? 2 : 1

/**
 * Os pagamentos achados por estado de cobrança: os aprovados, depois os que ainda podem
 * cobrar (um Pix pendente também: o cliente pode pagá-lo) e, por último, os que não
 * cobram (`NOT_CHARGING`). Em cada grupo, a ordem em que vieram.
 */
const byChargeState = (found: PaymentSearchResult[]): PaymentSearchResult[] =>
  [...found].sort((a, b) => chargeRank(a) - chargeRank(b))

async function findAttempt(payload: Payload, reference: string): Promise<Transaction | undefined> {
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    where: { 'mercadopago.reference': { equals: reference } },
  })
  return docs[0]
}

/** Pix ainda pendente no MP: o QR e a validade, ou só "vencido". */
function pixOf(payment: PaymentResponse, at: number): Omit<LastRead, 'at'> {
  if (payment.status !== 'pending' || payment.payment_method_id !== 'pix') return {}
  if (pixExpired(payment, at)) return { expired: true }
  const qr = payment.point_of_interaction?.transaction_data
  if (!qr?.qr_code || !qr.qr_code_base64 || !payment.date_of_expiration) return {}
  return {
    pix: {
      qrCode: qr.qr_code,
      qrCodeBase64: qr.qr_code_base64,
      expiresAt: payment.date_of_expiration,
    },
  }
}

/**
 * O Pix pendente da Confirmação: o QR, o valor da tentativa e, para o cliente saber de qual
 * compra é, só o primeiro nome e a cidade/UF da entrega, a mesma regra do resumo pago
 * (decisão B do dono, 07/12/2026: a página abre para quem tem o link).
 */
function pendingPixOf(
  tx: Transaction,
  totalCents: number,
  read: PixRead,
): NonNullable<CheckoutStatus['pix']> {
  const primeiroNome = tx.contact?.name?.trim().split(/\s+/)[0]
  const { city, state } = tx.delivery ?? {}
  return {
    ...read,
    totalCents,
    ...(primeiroNome && city && state ? { primeiroNome, cidade: city, uf: state } : {}),
  }
}

async function statusOf(
  payload: Payload,
  tx: Transaction,
  last: LastRead | undefined,
): Promise<CheckoutStatus> {
  // O `status_detail` cru fica no servidor: a resposta leva só o estado e, na recusa, a
  // categoria do motivo (P-1132).
  const statusDetail = tx.mercadopago?.statusDetail
  const status = (estado: CheckoutStatus['estado']): CheckoutStatus => ({ estado })
  // O MP aprovou e a loja não criou pedido (tentativa encerrada antes, ou valor diferente;
  // P-1129): o dinheiro entrou e o dono confere. A tela segue em "confirmando", nunca "vencido",
  // "cancelado", "recusado" nem um QR para pagar de novo (D-0045).
  if (tx.paymentIssue && tx.status !== 'succeeded') return status('aguardando')
  switch (tx.status) {
    case 'succeeded': {
      const orderID = idOf(tx.order)
      const order =
        orderID === undefined
          ? null
          : await payload.findByID({
              collection: 'orders',
              id: orderID,
              depth: 0,
              disableErrors: true,
            })
      if (!order) return status('aguardando')
      const resumo = summaryOf(payload, tx, order)
      return { ...status('pago'), pedido: order.id, ...(resumo ? { resumo } : {}) }
    }
    case 'pending': {
      // Cartão enviado ao MP: aprovado espera o pedido; o resto está em análise lá.
      if (tx.mercadopago?.paymentId && tx.mercadopago.paymentMethodId !== 'pix') {
        return status(statusDetail === 'accredited' ? 'aguardando' : 'em_analise')
      }
      if (last?.expired) return status('expirado')
      // Sem o valor gravado, nenhum QR: a tela nunca mostra um Pix sem dizer quanto ele cobra.
      return {
        ...status('aguardando'),
        ...(last?.pix && tx.amount ? { pix: pendingPixOf(tx, tx.amount, last.pix) } : {}),
      }
    }
    case 'processing':
      return status('aguardando')
    case 'failed': {
      // Fechada porque o MP não tinha nada dela: não é recusa (decisão do dono, 07/12/2026).
      // O código interno fica no banco e no log; a resposta pública leva só o estado.
      if (statusDetail === NOT_FOUND_IN_MP) return { estado: 'sem_cobranca' }
      // A forma da tentativa recusada: a Confirmação só mostra o motivo do cartão ao cartão.
      const method = tx.mercadopago?.paymentMethodId
      return {
        ...status('recusado'),
        // Sem o motivo gravado (o MP recusou a criação), sem categoria: a Confirmação mostra o
        // texto geral, como antes da P-1132.
        ...(statusDetail ? { recusa: refusalKindOf(statusDetail) } : {}),
        ...(method ? { forma: method === 'pix' ? ('pix' as const) : ('card' as const) } : {}),
      }
    }
    case 'expired':
      return status('expirado')
    case 'cancelled':
    case 'refunded':
      return status('cancelado')
  }
}

/**
 * Resumo do pedido pago: itens, frete, desconto e total da compra, forma, primeiro nome,
 * cidade/UF, prazo e o "chega até" (o dia do pedido em São Paulo + o prazo máximo em dias
 * úteis, pela regra da cotação). O desconto é o que falta dos itens + frete para o valor
 * pago (o do Pix, só nos produtos: `orderTotals`); se o valor pago passa dessa soma, fica
 * 0 e o pedido vai ao log. Pedido sem entrega, frete ou contato (anterior ao checkout),
 * sem itens ou com item sem título ou preço gravado → sem resumo (o pedido vai ao log, só
 * com o id).
 */
function summaryOf(payload: Payload, tx: Transaction, order: Order): CheckoutStatus['resumo'] {
  const { contact, delivery, shipping, amount } = order
  const primeiroNome = contact?.name?.trim().split(/\s+/)[0]
  if (
    !primeiroNome ||
    !delivery?.city ||
    !delivery.state ||
    shipping?.cents == null ||
    shipping.minDays == null ||
    shipping.maxDays == null ||
    amount == null
  ) {
    return undefined
  }
  // Sem itens, ou com item sem o título ou o preço gravados, o resumo mostraria lista
  // vazia, nome vazio ou R$ 0,00.
  const lines = order.items ?? []
  if (lines.length === 0 || lines.some((i) => !i.title?.trim() || i.unitPrice == null)) {
    payload.logger.warn({
      msg: 'Estado da compra: pedido sem itens ou com item sem título ou preço gravado, resumo não mostrado',
      orderID: order.id,
    })
    return undefined
  }
  const itens = lines.map((i) => ({
    title: i.title!,
    quantity: i.quantity,
    unitCents: i.unitPrice!,
  }))
  const itensCents = itens.reduce((sum, i) => sum + i.unitCents * i.quantity, 0)
  const descontoCents = itensCents + shipping.cents - amount
  if (descontoCents < 0) {
    payload.logger.warn({
      msg: 'Estado da compra: o valor pago passa dos itens mais o frete do pedido',
      orderID: order.id,
    })
  }
  return {
    itens,
    freteCents: shipping.cents,
    descontoCents: Math.max(0, descontoCents),
    totalCents: amount,
    forma: tx.mercadopago?.paymentMethodId === 'pix' ? 'pix' : 'card',
    primeiroNome,
    cidade: delivery.city,
    uf: delivery.state,
    prazoMin: shipping.minDays,
    prazoMax: shipping.maxDays,
    chegaAte: saoPauloDayKey(addBusinessDays(new Date(order.createdAt), shipping.maxDays)),
  }
}
