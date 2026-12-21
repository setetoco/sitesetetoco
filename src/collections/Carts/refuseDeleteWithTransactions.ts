import { APIError, type CollectionBeforeDeleteHook } from 'payload'

import { CART_BUSY, lockCart, lockCartForClient } from './lockCart'

/**
 * Carrinho com transação não pode ser apagado, em qualquer status (uma `failed`
 * ainda pode ser aprovada pelo webhook): sem o carrinho, um pagamento em dobro
 * viraria pedido normal (src/payments/mercadopago/settle.ts). Vale para admin,
 * dono e convidado. No login, carrinho de convidado com tentativa que ainda cobra nem chega a
 * ser juntado ao da conta, e o com histórico só é esvaziado (src/lib/cart/mergeGuestCart.ts).
 */
export const refuseDeleteWithTransactions: CollectionBeforeDeleteHook = async ({ id, req }) => {
  // Travado até o commit do delete: uma tentativa sendo criada agora termina antes da
  // contagem, e a transação nova é vista. Carrinho já comprado não trava, e não precisa:
  // ele só fica comprado por uma transação já gravada, que a contagem acha. Pela API (o cliente,
  // o painel), a espera tem prazo: passou, 409 "um de cada vez" (P-1728); o servidor espera.
  if (req.payloadAPI === 'local') await lockCart(req, id)
  else if ((await lockCartForClient(req, id, 'api')) === 'busy') throw new APIError(CART_BUSY, 409)
  const { totalDocs } = await req.payload.count({
    collection: 'transactions',
    where: { cart: { equals: id } },
    req,
  })
  if (totalDocs > 0) {
    throw new APIError('Este carrinho tem pagamento registrado e não pode ser apagado.', 409)
  }
}
