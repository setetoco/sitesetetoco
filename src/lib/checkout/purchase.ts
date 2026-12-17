import type { Payload } from 'payload'

import { DOUBLE_PAYMENT } from '@/lib/orderIssue'

/**
 * A referência da tentativa que comprou o carrinho: a 1ª paga (`succeeded`) que não é pagamento em
 * dobro (no empate, o menor id); sem ela, `null`. O `purchasedAt` e a tentativa paga são gravados
 * juntos (`settlePayment`, uma transação de banco), e só uma tentativa compra o carrinho (D-0049).
 * A Confirmação que vale para a tela do carrinho já comprado (o "Conferir" e o pagamento anterior).
 */
export async function purchaseReference(payload: Payload, cartID: number): Promise<string | null> {
  const { docs } = await payload.find({
    collection: 'transactions',
    depth: 0,
    limit: 1,
    pagination: false,
    select: { mercadopago: true },
    sort: ['createdAt', 'id'],
    where: {
      and: [
        { cart: { equals: cartID } },
        { status: { equals: 'succeeded' } },
        // No adaptador do Postgres, o `not_equals` inclui o vazio (o pedido sem problema).
        { 'order.stockIssue': { not_equals: DOUBLE_PAYMENT } },
      ],
    },
  })
  return docs[0]?.mercadopago?.reference ?? null
}
