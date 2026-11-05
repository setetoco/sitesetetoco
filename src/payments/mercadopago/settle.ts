import { commitTransaction, initTransaction, killTransaction, type PayloadRequest } from 'payload'

import { DOUBLE_PAYMENT, STOCK_ISSUE } from '@/lib/orderIssue'
import type { Transaction } from '@/payload-types'

import { idOf } from './amount'
import type { PaymentResponse } from './client'

export type SettleResult =
  'order-created' | 'already-settled' | 'failed' | 'expired' | 'cancelled' | 'ignored'

/**
 * Aplica um pagamento do MP (lido da API, nunca do corpo da notificação) à
 * transação dele. Aprovado: liquida e cria o pedido; recusado/vencido: fecha a
 * transação; o resto (pendente, estorno da etapa 15): nada.
 */
export async function settlePayment(
  req: PayloadRequest,
  payment: PaymentResponse,
): Promise<SettleResult> {
  const { payload } = req
  const paymentId = String(payment.id)
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 2,
    pagination: false,
    where: { 'mercadopago.paymentId': { equals: paymentId } },
    req,
  })
  if (docs.length > 1) {
    payload.logger.error({ msg: 'paymentId duplicado em mais de uma transação', paymentId })
    return 'ignored'
  }
  const transaction = docs[0] ?? (await recoverByReference(req, payment))
  if (!transaction) {
    payload.logger.warn({ msg: 'Webhook do Mercado Pago para pagamento sem transação', paymentId })
    return 'ignored'
  }
  if (
    !payment.external_reference ||
    payment.external_reference !== transaction.mercadopago?.reference
  ) {
    payload.logger.error({
      msg: 'Pagamento do MP aponta para outra transação',
      paymentId,
      transactionID: transaction.id,
    })
    return 'ignored'
  }

  if (payment.status === 'approved') return approve(req, transaction, payment)
  const closedAs = closedStatus(payment)
  if (!closedAs) return 'ignored'
  const closed = await updatePending(req, transaction.id, {
    status: closedAs,
    mercadopago: { statusDetail: payment.status_detail },
  })
  return closed ? closedAs : 'already-settled'
}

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

type TransactionWrite = {
  status?: Transaction['status']
  mercadopago?: Partial<NonNullable<Transaction['mercadopago']>>
}

/**
 * Grava na transação só se ela ainda estiver `pending`, numa única troca
 * atômica: se o webhook ou outra tentativa a pegou antes, não grava (false).
 * Só as colunas passadas mudam; o resto da linha fica como está.
 */
export async function updatePending(
  req: PayloadRequest,
  id: number,
  data: TransactionWrite,
): Promise<boolean> {
  const updated = await req.payload.db.updateOne({
    collection: 'transactions',
    where: { and: [{ id: { equals: id } }, { status: { equals: 'pending' } }] },
    data,
    options: { atomic: true },
    req,
  })
  return !!updated
}

/** O MP cobrou exatamente o valor da transação, em reais. */
function amountMatches(transaction: Transaction, payment: PaymentResponse): boolean {
  const paidCents = Math.round((payment.transaction_amount ?? 0) * 100)
  return paidCents === transaction.amount && payment.currency_id === 'BRL'
}

/**
 * O initiatePayment criou o pagamento no MP mas não recebeu a resposta (rede,
 * tempo esgotado): a transação ficou `pending` sem `paymentId`. Acha pela
 * referência da tentativa (`external_reference`) e, se o valor bate, grava o id
 * para o resto do fluxo.
 */
async function recoverByReference(
  req: PayloadRequest,
  payment: PaymentResponse,
): Promise<Transaction | undefined> {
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
    payload.logger.error({
      msg: 'Pagamento do MP com valor diferente da transação: paymentId não gravado',
      paymentId: String(payment.id),
      transactionID: transaction.id,
    })
    return undefined
  }
  return payload.update({
    collection: 'transactions',
    id: transaction.id,
    depth: 0,
    data: { mercadopago: { ...transaction.mercadopago, paymentId: String(payment.id) } },
    req,
  })
}

/**
 * Liquida um pagamento aprovado numa transação do banco: trava a transação
 * (`pending` ou `failed` sem pedido → `processing`, atômico: o 2º webhook não
 * passa; `failed` é a tentativa fechada pela reconciliação que o MP aprovou
 * depois), marca o carrinho como comprado, baixa o estoque item a item sem nunca
 * ficar negativo, cria o pedido e fecha a transação. Faltou estoque: desfaz as
 * baixas daquele pedido e ele nasce com `STOCK_ISSUE`. Carrinho já comprado por
 * outra tentativa: não baixa estoque e o pedido nasce com `DOUBLE_PAYMENT` (o
 * cliente pagou; o reembolso é manual até a etapa 15).
 */
async function approve(
  req: PayloadRequest,
  transaction: Transaction,
  payment: PaymentResponse,
): Promise<SettleResult> {
  const { payload } = req
  if (!amountMatches(transaction, payment)) {
    payload.logger.error({
      msg: 'Pagamento aprovado com valor diferente da transação: pedido não criado',
      paymentId: String(payment.id),
      transactionID: transaction.id,
    })
    return 'ignored'
  }

  const shouldCommit = await initTransaction(req)
  try {
    const claimed = await payload.db.updateOne({
      collection: 'transactions',
      where: {
        and: [
          { id: { equals: transaction.id } },
          { status: { in: ['pending', 'failed'] } },
          { order: { exists: false } },
        ],
      },
      data: { status: 'processing' },
      options: { atomic: true },
      req,
    })
    if (!claimed) {
      if (shouldCommit) await commitTransaction(req)
      return 'already-settled'
    }

    const items = (transaction.items ?? []).map((i) => ({
      product: idOf(i.product),
      variant: idOf(i.variant),
      quantity: i.quantity,
      title: i.title,
      unitPrice: i.unitPrice,
    }))
    // Troca atômica no carrinho: dois webhooks do mesmo carrinho ao mesmo tempo
    // esperam um pelo outro aqui e só o 1º o marca como comprado.
    const cartID = idOf(transaction.cart)
    const doublePayment =
      cartID !== undefined &&
      !(await payload.db.updateOne({
        collection: 'carts',
        where: { and: [{ id: { equals: cartID } }, { purchasedAt: { exists: false } }] },
        data: { purchasedAt: new Date().toISOString() },
        options: { atomic: true },
        req,
      }))
    const outOfStock = !doublePayment && !(await takeStock(req, items))
    const issue = doublePayment ? DOUBLE_PAYMENT : outOfStock ? STOCK_ISSUE : undefined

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
        status: 'processing',
        transactions: [transaction.id],
        ...(issue ? { stockIssue: issue } : {}),
      },
      req,
    })
    await payload.update({
      collection: 'transactions',
      id: transaction.id,
      data: {
        order: order.id,
        status: 'succeeded',
        mercadopago: { ...transaction.mercadopago, statusDetail: payment.status_detail },
      },
      req,
    })
    if (issue) {
      payload.logger.warn({
        msg: doublePayment
          ? 'Pagamento em dobro do carrinho: reembolsar'
          : 'Pedido pago sem estoque: reembolsar',
        orderID: order.id,
        transactionID: transaction.id,
      })
    }
    if (shouldCommit) await commitTransaction(req)
    return 'order-created'
  } catch (error) {
    if (shouldCommit) await killTransaction(req)
    throw error
  }
}

type StockItem = { product?: number; variant?: number; quantity: number }

/**
 * Baixa o estoque de todos os itens ou de nenhum. Cada baixa é um único
 * `UPDATE … SET inventory = inventory - q WHERE id = ? AND inventory >= q`
 * (`atomic`): dois webhooks pelo último item não passam os dois. Sempre na
 * ordem (coleção, id): dois pedidos com os mesmos itens travam as linhas na
 * mesma sequência e não entram em deadlock no Postgres.
 */
async function takeStock(req: PayloadRequest, unordered: StockItem[]): Promise<boolean> {
  const items = [...unordered].sort((a, b) => {
    const ca = a.variant ? 'variants' : 'products'
    const cb = b.variant ? 'variants' : 'products'
    return ca.localeCompare(cb) || (a.variant ?? a.product ?? 0) - (b.variant ?? b.product ?? 0)
  })
  const taken: { collection: 'products' | 'variants'; id: number; quantity: number }[] = []
  const change = (collection: 'products' | 'variants', id: number, delta: number, guard: boolean) =>
    req.payload.db.updateOne({
      collection,
      where: {
        and: [
          { id: { equals: id } },
          ...(guard ? [{ inventory: { greater_than_equal: -delta } }] : []),
        ],
      },
      data: { inventory: { $inc: delta } },
      options: { atomic: true },
      req,
    })

  for (const item of items) {
    const collection = item.variant ? 'variants' : 'products'
    const id = item.variant ?? item.product
    const ok = id !== undefined && (await change(collection, id, -item.quantity, true))
    if (!ok) {
      for (const t of taken) await change(t.collection, t.id, t.quantity, false)
      return false
    }
    taken.push({ collection, id, quantity: item.quantity })
  }
  return true
}
