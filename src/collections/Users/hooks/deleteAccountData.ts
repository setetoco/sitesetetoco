import { APIError, type CollectionBeforeDeleteHook } from 'payload'

/**
 * Apagar a conta apaga junto os dados pessoais que só servem a ela (P-2106, decisão 5 da parte 6):
 * os endereços salvos (nome, telefone, endereço) e os carrinhos abertos sem pagamento. Fica o que
 * é da compra: pedido, tentativa, carrinho comprado e carrinho com tentativa (o de um Pix aberto:
 * pago depois, vira pedido como sempre; o carrinho com tentativa nem pode ser apagado,
 * `refuseDeleteWithTransactions`). Na mesma transação do apagar (`req`): se algo não sai (uma
 * tentativa nasceu agora num carrinho), nada sai e o admin tenta de novo. Só o admin apaga conta,
 * e uma de cada vez (`disableBulkDelete`: no lote o Payload salvaria a parte que saiu).
 * Sem trava na linha da conta: um `for update` aqui se travaria com o pagamento (que trava o
 * carrinho e depois grava a tentativa que aponta para a conta). O que a cliente gravar no mesmo
 * instante em que o admin apaga (um endereço salvo no checkout) fica sem a conta: raro, anotado
 * na P-2106. O próprio apagar prende a linha da conta: se o pagamento dela vira pedido naquele
 * instante, o Postgres pode desfazer um dos dois (o apagar se tenta de novo; a venda volta no
 * reenvio do Mercado Pago). Lido no código, não reproduzido: P-1194.
 */
export const deleteAccountData: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const { payload } = req
  const addresses = await payload.delete({
    collection: 'addresses',
    where: { customer: { equals: id } },
    depth: 0,
    overrideAccess: true,
    req,
  })
  const { docs: open } = await payload.find({
    collection: 'carts',
    where: { and: [{ customer: { equals: id } }, { purchasedAt: { exists: false } }] },
    select: {},
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  const openIds = open.map((cart) => cart.id)
  const { docs: attempts } = openIds.length
    ? await payload.find({
        collection: 'transactions',
        where: { cart: { in: openIds } },
        select: { cart: true },
        depth: 0,
        pagination: false,
        overrideAccess: true,
        req,
      })
    : { docs: [] }
  const withAttempt = new Set(
    attempts.map(({ cart }) => (typeof cart === 'object' ? cart?.id : cart)),
  )
  const toDelete = openIds.filter((cartId) => !withAttempt.has(cartId))
  const carts = toDelete.length
    ? await payload.delete({
        collection: 'carts',
        where: { id: { in: toDelete } },
        depth: 0,
        overrideAccess: true,
        req,
      })
    : { errors: [] }
  if (addresses.errors.length > 0 || carts.errors.length > 0) {
    throw new APIError(
      'Não foi possível apagar esta conta agora. Nada foi apagado. Tente de novo.',
      409,
    )
  }
}
