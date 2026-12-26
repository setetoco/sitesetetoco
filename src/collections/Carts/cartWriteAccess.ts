import type { Access, CollectionConfig, PayloadRequest, Where } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { idOf } from '@/lib/product/stock'

import { CART_ITEMS_LOCKED } from './lockCartEdits'

/** O carrinho com que a conta de admin compra na loja: o dela, ou o de convidado deste aparelho. */
const ownCart = (req: PayloadRequest): Where => {
  const { cartSecret } = req.context
  return {
    or: [
      { customer: { equals: req.user!.id } },
      ...(typeof cartSecret === 'string' && cartSecret ? [{ secret: { equals: cartSecret } }] : []),
    ],
  }
}

/**
 * No painel, o carrinho é só para olhar (D-0100). O admin não o cria, não o muda nem o apaga; a conta dele
 * segue comprando na loja: cria o próprio carrinho e mexe nos itens pelas 4 rotas
 * travadas (`lockCartEdits`). Quem não é admin segue pela regra do plugin. Para na
 * subida se o plugin não tiver a regra.
 */
export function cartWriteAccess(
  access: CollectionConfig['access'],
): NonNullable<CollectionConfig['access']> {
  const forAdmin = (operation: 'create' | 'update' | 'delete', rule: Access): Access => {
    const plugin = access?.[operation]
    if (!plugin) throw new Error(`Acesso "${operation}" do plugin não encontrado em carts.`)
    return (args) => (isAdmin(args) ? rule(args) : plugin(args))
  }
  return {
    ...access,
    // O painel pergunta sem `data` (a lista) ou com um `_status` (a tela do registro), que o carrinho não
    // tem: nem o botão nem a tela de criar abrem.
    create: forAdmin('create', ({ data, req }) => {
      if (!data || '_status' in data) return false
      return data.customer == null || idOf(data.customer) === req.user?.id
    }),
    update: forAdmin('update', ({ req }) =>
      req.context[CART_ITEMS_LOCKED] === true ? ownCart(req) : false,
    ),
    delete: forAdmin('delete', () => false),
  }
}
