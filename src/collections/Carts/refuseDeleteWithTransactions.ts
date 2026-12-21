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
  // ele só fica comprado por uma transação já gravada, que a contagem acha. O `DELETE
  // /api/carts/:id` (o cliente, o painel) quase não espera a linha: passou, 409 "um de cada vez"
  // (P-1728). Os outros esperam: o servidor e o apagar da conta (que apaga os carrinhos dela num
  // lote só), em que o prazo abortaria a transação inteira e daria 500 em vez da recusa dele. O
  // lote direto na API não chega aqui (`disableBulkDelete`, src/plugins/index.ts).
  const byId = req.routeParams?.collection === 'carts' && req.routeParams?.id !== undefined
  if (req.payloadAPI !== 'local' && byId) {
    if ((await lockCartForClient(req, id, 'api')) === 'busy') throw new APIError(CART_BUSY, 409)
  } else await lockCart(req, id)
  const { totalDocs } = await req.payload.count({
    collection: 'transactions',
    where: { cart: { equals: id } },
    req,
  })
  if (totalDocs > 0) {
    throw new APIError('Este carrinho tem pagamento registrado e não pode ser apagado.', 409)
  }
}
