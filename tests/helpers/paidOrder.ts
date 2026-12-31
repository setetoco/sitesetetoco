import type { Payload } from 'payload'

import { storedCheckoutData } from './checkoutData'

/**
 * Um pedido pago da conta, gravado pela API local como a liquidação o grava (o retrato, a entrega, o
 * frete e a tentativa paga). `reference`: a da tentativa, para abrir a Confirmação dela.
 * `stockIssue`: a marca de problema interno (o pedido "Em análise pela loja"). `noRecipient`: o
 * pedido sem "quem recebe" (o nome é o de quem comprou). Devolve o código. Dados fictícios.
 */
export async function createPaidOrder(
  payload: Payload,
  {
    customer,
    product,
    seq = 0,
    reference = crypto.randomUUID(),
    stockIssue,
    noRecipient = false,
  }: {
    customer: number
    product?: number
    seq?: number
    reference?: string
    stockIssue?: string
    noRecipient?: boolean
  },
): Promise<string> {
  const stored = storedCheckoutData()
  const tx = await payload.create({
    collection: 'transactions',
    data: {
      customer,
      amount: 11850,
      currency: 'BRL',
      paymentMethod: 'mercadopago',
      status: 'succeeded',
      mercadopago: {
        reference,
        paymentId: `e2e-${Date.now()}-${seq}`,
        paymentMethodId: 'pix',
        paidAmount: 11850,
      },
    },
  })
  const order = await payload.create({
    collection: 'orders',
    data: {
      customer,
      amount: 11850,
      currency: 'BRL',
      status: 'processing',
      transactions: [tx.id],
      items: [
        {
          product,
          quantity: 2,
          title: 'Vela de sete dias',
          variantTitle: 'Cor: Branca',
          unitPrice: 5000,
        },
      ],
      ...stored,
      delivery: noRecipient ? { ...stored.delivery, recipient: null } : stored.delivery,
      ...(stockIssue ? { stockIssue } : {}),
    },
  })
  await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
  return order.code!
}
