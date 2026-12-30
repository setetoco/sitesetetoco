import type { Payload, PayloadRequest } from 'payload'

import type { Cart } from '@/payload-types'

/**
 * O carrinho `cartID` se ele é da conta `userID` (P-1152); senão, `null` (convidado, mesmo com o
 * segredo, ou outra conta: o mesmo 404). A regra de "a dona do carrinho", a mesma nas rotas do
 * checkout (depois do `signedInGate`) e no `buyerOf` do pagamento. Com `req`, dentro da transação
 * dele. O erro do banco sobe.
 */
export function cartOfUser(
  payload: Payload,
  userID: number,
  cartID: number | string,
  req?: PayloadRequest,
): Promise<Cart | null> {
  return payload.db.findOne<Cart>({
    collection: 'carts',
    where: { and: [{ id: { equals: cartID } }, { customer: { equals: userID } }] },
    ...(req ? { req } : {}),
  })
}
