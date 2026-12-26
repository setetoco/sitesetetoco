import { APIError, type CollectionBeforeChangeHook, type PayloadRequest } from 'payload'

import { cartPurchased } from '@/lib/checkout/purchase'
import { idOf } from '@/lib/product/stock'
import type { Transaction } from '@/payload-types'

/** O carrinho da tentativa foi comprado; sem carrinho, na dúvida, sim. */
const bought = async (req: PayloadRequest, tx: Transaction): Promise<boolean> => {
  const cart = idOf(tx.cart)
  return cart === undefined || cartPurchased(req.payload, cart, req)
}

/**
 * Salvar a tentativa pelo painel (com conta) nunca desfaz o que o servidor gravou depois de a tela abrir. O
 * painel manda a linha inteira, e a marca de dinheiro sem pedido, que barra a cobrança nova, sumiria. Aqui
 * a linha é travada até o commit e lida de novo, como em `keepServerMarks`:
 * - a marca e os dados do Mercado Pago, só leitura no painel, ficam os do banco;
 * - a já paga não troca de situação nem de pedido, que a loja conferiu com o pagamento: o painel recusa e
 *   diz por quê, em vez de salvar só uma parte. O reembolso e a contestação são marcados no pedido. A
 *   marcada como paga à mão, sem o carrinho comprado, não conta: o dono precisa poder voltar atrás.
 */
export const keepAttemptMarks: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || !req.user) return data
  const id = Number((originalDoc as { id?: unknown } | undefined)?.id)
  if (!Number.isInteger(id)) return data
  const row = (await req.payload.db.updateOne({
    collection: 'transactions',
    where: { id: { equals: id } },
    // Sem mudar nada, nem o `updatedAt`: só a trava da linha.
    data: { amount: { $inc: 0 }, updatedAt: null },
    options: { atomic: true },
    req,
  })) as Transaction | null
  if (!row) return data
  const order = idOf(row.order)
  const changes =
    (data.status !== undefined && data.status !== row.status) ||
    (data.order !== undefined && idOf(data.order) !== order)
  if (changes && row.status === 'succeeded' && order !== undefined && (await bought(req, row))) {
    throw new APIError(
      `Esta tentativa já está paga, com o pedido nº ${order}. A situação e o pedido dela não mudam por aqui. Recarregue a página.`,
      409,
    )
  }
  return { ...data, paymentIssue: row.paymentIssue ?? null, mercadopago: row.mercadopago }
}
