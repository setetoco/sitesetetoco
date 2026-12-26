import type { Payload } from 'payload'

import { storedCheckoutData } from './checkoutData'

/**
 * Um pedido pago da conta, gravado pela API local como a liquidação o grava (o retrato, a entrega, o
 * frete e a tentativa paga). `reference`: a da tentativa, para abrir a Confirmação dela. Devolve o
 * código. Dados fictícios.
 */
export async function createPaidOrder(
  payload: Payload,
  {
    customer,
    product,
    seq = 0,
    reference = crypto.randomUUID(),
  }: { customer: number; product?: number; seq?: number; reference?: string },
): Promise<string> {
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
      ...storedCheckoutData(),
    },
  })
  await payload.update({ collection: 'transactions', id: tx.id, data: { order: order.id } })
  return order.code!
}
