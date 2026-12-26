import type { CollectionBeforeChangeHook } from 'payload'

import { idOf } from '@/lib/product/stock'
import type { Transaction } from '@/payload-types'

/** As situações que uma tela aberta antes da aprovação devolveria à tentativa já paga. */
const BEFORE_APPROVAL: readonly unknown[] = [
  'pending',
  'processing',
  'failed',
] satisfies Transaction['status'][]

/**
 * Salvar a tentativa pelo painel (com conta) nunca apaga o que o servidor gravou depois de a tela abrir. O
 * painel manda a linha inteira, e a marca de dinheiro sem pedido, que barra a cobrança nova, sumiria. Aqui
 * a linha é travada até o commit e lida de novo, como em `keepServerMarks`:
 * - a marca e os dados do Mercado Pago, só leitura no painel, ficam os do banco;
 * - a já paga segue com o pedido dela, que a loja conferiu, e não volta a uma situação de antes da
 *   aprovação: a leitura seguinte criaria outro pedido.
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
  const paid = row.status === 'succeeded' && order !== undefined
  return {
    ...data,
    paymentIssue: row.paymentIssue ?? null,
    mercadopago: row.mercadopago,
    ...(paid ? { order } : {}),
    ...(paid && BEFORE_APPROVAL.includes(data.status) ? { status: row.status } : {}),
  }
}
