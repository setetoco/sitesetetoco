import {
  commitTransaction,
  type Endpoint,
  initTransaction,
  killTransaction,
  type PayloadRequest,
  type Where,
} from 'payload'

type ID = number | string
const isID = (v: unknown): v is ID => typeof v === 'number' || (typeof v === 'string' && v !== '')

/** Corpo do POST sem consumi-lo: o handler do plugin lê o original (addDataAndFileToRequest). */
async function bodyOf(req: PayloadRequest): Promise<Record<string, unknown> | undefined> {
  if (req.data) return req.data
  try {
    return (await req.clone?.().json()) as Record<string, unknown> | undefined
  } catch {
    return undefined
  }
}

/**
 * Trava a linha do carrinho até o commit (UPDATE sem efeito, o mesmo do createAttempt em
 * src/payments/mercadopago/initiatePayment.ts). `null` se não existe, já foi comprado ou
 * não casa com `extra` (segredo do convidado).
 */
const lock = (req: PayloadRequest, id: ID, extra: Where[] = []) =>
  req.payload.db.updateOne({
    collection: 'carts',
    where: { and: [{ id: { equals: id } }, { purchasedAt: { exists: false } }, ...extra] },
    data: { purchasedAt: null, updatedAt: null },
    options: { atomic: true },
    req,
  })

/**
 * Move as transações do carrinho de convidado (G) para o da conta (U), com as linhas dos
 * dois travadas em ordem de id (uma tentativa de pagamento em andamento em qualquer um
 * termina antes). Não move, e devolve `false`, se G ou U já foi comprado, se G tem
 * transação `succeeded` (U responderia "já comprado" a itens novos) ou se o segredo não
 * é o de G.
 */
async function moveTransactions(
  req: PayloadRequest,
  sourceID: ID,
  sourceSecret: string,
  targetID: ID,
): Promise<boolean> {
  const carts = [
    { id: sourceID, extra: [{ secret: { equals: sourceSecret } }] },
    { id: targetID, extra: [] },
  ].sort((a, b) => Number(a.id) - Number(b.id))
  for (const { id, extra } of carts) if (!(await lock(req, id, extra))) return false
  const { totalDocs: paid } = await req.payload.count({
    collection: 'transactions',
    where: { and: [{ cart: { equals: sourceID } }, { status: { equals: 'succeeded' } }] },
    req,
  })
  if (paid > 0) return false
  await req.payload.db.updateMany({
    collection: 'transactions',
    where: { cart: { equals: sourceID } },
    data: { cart: Number(targetID) },
    returning: false,
    req,
  })
  return true
}

/**
 * Envolve o endpoint `POST /:id/merge` do plugin (login com carrinho de convidado):
 * na mesma transação de banco da mescla, move as transações do carrinho de convidado
 * para o da conta antes de o plugin somar os itens e apagar o de convidado. Assim o
 * Pix gerado como convidado continua ligado à compra: a reconciliação da próxima
 * tentativa o lê no carrinho da conta e, se ele for pago depois de outra tentativa,
 * o webhook marca "pagamento em dobro" (src/payments/mercadopago/). Carrinho já
 * comprado ou com `succeeded`: nada é movido e a mescla segue como no plugin, itens
 * somados e o de convidado fica (refuseDeleteWithTransactions). Segredo errado ou
 * carrinho inexistente: o plugin responde 404 e nada muda.
 */
export const moveTransactionsOnMerge = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  handler: async (req) => {
    const body = await bodyOf(req)
    const sourceID = body?.sourceCartID
    const sourceSecret = body?.sourceSecret
    const targetID = req.routeParams?.id
    // Sem login ou sem dados: o plugin responde 401/400.
    if (!req.user || !isID(sourceID) || typeof sourceSecret !== 'string' || !isID(targetID)) {
      return endpoint.handler(req)
    }
    // Já dentro de uma transação de outro: não é a mescla do navegador; segue como no plugin.
    if (!(await initTransaction(req))) return endpoint.handler(req)
    try {
      if (!(await moveTransactions(req, sourceID, sourceSecret, targetID))) {
        await killTransaction(req)
        return endpoint.handler(req)
      }
      const res = await endpoint.handler(req)
      if (!res.ok) {
        await killTransaction(req)
        return res
      }
      // O plugin engole a falha ao apagar o carrinho de convidado, mas o delete do Payload
      // já desfez a transação inteira: sem nada gravado, não responde sucesso.
      if (!req.transactionID) {
        return Response.json(
          { success: false, message: 'Não foi possível juntar os carrinhos. Tente de novo.' },
          { status: 500 },
        )
      }
      await commitTransaction(req)
      return res
    } catch (error) {
      await killTransaction(req)
      throw error
    }
  },
})
