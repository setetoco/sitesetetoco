import type { Payload, PayloadRequest } from 'payload'

import { signedInUser } from '@/lib/auth/signedInUser'
import type { Cart } from '@/payload-types'

/**
 * O carrinho `cartID` se ele é da conta `userID` (P-1152); senão, `null`. A regra de "a dona do
 * carrinho", a mesma no `ownedCart` das rotas e no `buyerOf` do pagamento. Com `req`, dentro da
 * transação dele. O erro do banco sobe.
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

/**
 * O carrinho da conta logada, para as rotas do checkout que só a dona usa (`/checkout/pix-aberto`,
 * `/checkout/tentativa`, `/checkout/anterior`): sem login → `'signedOut'` (401, e a tela pede para
 * entrar); carrinho de convidado (mesmo com o segredo, que as rotas não leem) ou de outra conta → `null`
 * (o mesmo 404 nos dois). O erro do banco sobe, também ao ler a conta (503).
 */
export async function ownedCart(
  payload: Payload,
  headers: Headers,
  cartID: number,
): Promise<Cart | 'signedOut' | null> {
  const user = await signedInUser(payload, headers)
  return user ? cartOfUser(payload, user.id, cartID) : 'signedOut'
}
