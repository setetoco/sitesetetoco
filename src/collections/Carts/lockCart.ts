import type { PayloadRequest } from 'payload'

import type { Cart } from '@/payload-types'

/**
 * Trava a linha do carrinho até o commit da transação de banco do `req`: um UPDATE
 * sem efeito (não muda nem o `updatedAt`), atômico, só em carrinho ainda não
 * comprado. Quem mais mexe nesse carrinho ao mesmo tempo (criar tentativa de
 * pagamento, apagar) espera aqui e vê o que foi gravado. Devolve o carrinho travado
 * ou `null` se ele não existe ou já foi comprado (`purchasedAt`).
 */
export const lockCart = (req: PayloadRequest, id: number | string): Promise<Cart | null> =>
  req.payload.db.updateOne({
    collection: 'carts',
    where: { and: [{ id: { equals: id } }, { purchasedAt: { exists: false } }] },
    data: { purchasedAt: null, updatedAt: null },
    options: { atomic: true },
    req,
  })
