import type { Payload } from 'payload'

import type { Cart } from '@/payload-types'

/**
 * O carrinho da conta logada (P-1152), para as rotas do checkout que só a dona usa
 * (`/checkout/pix-aberto`, `/checkout/tentativa`, `/checkout/anterior`): sem login, carrinho de
 * convidado (mesmo com o segredo, que as rotas não leem) ou de outra conta → `null`, e a rota
 * responde o mesmo 404 nos três casos. O erro do banco sobe (a rota responde 503).
 */
export async function ownedCart(
  payload: Payload,
  headers: Headers,
  cartID: number,
): Promise<Cart | null> {
  const { user } = await payload.auth({ headers })
  if (!user) return null
  return payload.db.findOne<Cart>({
    collection: 'carts',
    where: { and: [{ id: { equals: cartID } }, { customer: { equals: user.id } }] },
  })
}
