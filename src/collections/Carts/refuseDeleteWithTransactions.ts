import { APIError, type CollectionBeforeDeleteHook } from 'payload'

/**
 * Carrinho com transação não pode ser apagado, em qualquer status (uma `failed`
 * ainda pode ser aprovada pelo webhook): sem o carrinho, um pagamento em dobro
 * viraria pedido normal (src/payments/mercadopago/settle.ts). Vale para admin,
 * dono e convidado. No login, a mescla do carrinho de convidado move as transações
 * dele para o carrinho da conta antes de apagá-lo (moveTransactionsOnMerge.ts); se
 * não puder mover, o plugin engole esta recusa e o carrinho de origem fica.
 */
export const refuseDeleteWithTransactions: CollectionBeforeDeleteHook = async ({ id, req }) => {
  // Trava a linha do carrinho até o commit do delete (UPDATE sem efeito, o mesmo do
  // createAttempt em src/payments/mercadopago/initiatePayment.ts): uma tentativa
  // sendo criada agora termina antes da contagem, e a transação nova é vista. Carrinho
  // já comprado não trava, e não precisa: ele só fica comprado por uma transação já
  // gravada, que a contagem acha.
  await req.payload.db.updateOne({
    collection: 'carts',
    where: { and: [{ id: { equals: id } }, { purchasedAt: { exists: false } }] },
    data: { purchasedAt: null, updatedAt: null },
    options: { atomic: true },
    req,
  })
  const { totalDocs } = await req.payload.count({
    collection: 'transactions',
    where: { cart: { equals: id } },
    req,
  })
  if (totalDocs > 0) {
    throw new APIError('Este carrinho tem pagamento registrado e não pode ser apagado.', 409)
  }
}
