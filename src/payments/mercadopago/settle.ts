import { commitTransaction, initTransaction, killTransaction, type PayloadRequest } from 'payload'

import type { Transaction } from '@/payload-types'

import { idOf } from './amount'
import type { PaymentResponse } from './client'

/** Marca do pedido pago sem estoque: o admin mostra o alerta; estorno é a etapa 15. */
const STOCK_ISSUE = 'sem estoque — reembolsar'
/** Carrinho já comprado por outra tentativa: o cliente pagou 2×, o pedido nasce sem baixar estoque. */
const DOUBLE_PAYMENT = 'pagamento em dobro — reembolsar'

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

  switch (payment.status) {
    case 'approved':
      return approve(req, transaction, payment)
    case 'rejected':
      return close(req, transaction, 'failed', payment)
    case 'cancelled':
      return close(
        req,
        transaction,
        payment.status_detail === 'expired' ? 'expired' : 'cancelled',
        payment,
      )
    default:
      return 'ignored'
  }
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

/** Fecha uma transação ainda pendente (só uma vez: a troca é atômica). */
async function close(
  req: PayloadRequest,
  transaction: Transaction,
  status: 'failed' | 'expired' | 'cancelled',
  payment: PaymentResponse,
): Promise<SettleResult> {
  const closed = await req.payload.db.updateOne({
    collection: 'transactions',
    where: { and: [{ id: { equals: transaction.id } }, { status: { equals: 'pending' } }] },
    data: {
      status,
      mercadopago: { ...transaction.mercadopago, statusDetail: payment.status_detail },
    },
    options: { atomic: true },
    req,
  })
  return closed ? status : 'already-settled'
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
        items: items.map(({ product, variant, quantity }) => ({ product, variant, quantity })),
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
