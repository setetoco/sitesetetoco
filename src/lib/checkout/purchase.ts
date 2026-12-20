import type { Payload, PayloadRequest } from 'payload'

import { DOUBLE_PAYMENT } from '@/lib/orderIssue'
import type { Cart } from '@/payload-types'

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

/**
 * O carrinho já foi comprado (`purchasedAt`, gravado junto com a tentativa paga, D-0049), ou nem
 * existe mais. Lido do banco agora; com `req`, dentro da transação dele. O erro do banco sobe.
 */
export async function cartPurchased(
  payload: Payload,
  cartID: number,
  req?: PayloadRequest,
): Promise<boolean> {
  const cart = await payload.db.findOne<Cart>({
    collection: 'carts',
    where: { id: { equals: cartID } },
    ...(req ? { req } : {}),
  })
  return !cart || Boolean(cart.purchasedAt)
}
