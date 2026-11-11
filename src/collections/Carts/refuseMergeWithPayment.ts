import type { CollectionConfig, Endpoint, PayloadRequest } from 'payload'

import type { Cart } from '@/payload-types'

const REFUSED = 'Este carrinho tem um pagamento registrado e não foi juntado ao da sua conta.'
const UNREADABLE = 'Não foi possível ler os dados do carrinho.'

type ID = number | string
const isID = (v: unknown): v is ID => typeof v === 'number' || (typeof v === 'string' && v !== '')
const refuse = (status: number, message: string) =>
  Response.json({ success: false, message }, { status })

/**
 * Corpo do POST sem consumi-lo (o handler do plugin lê o original com
 * `addDataAndFileToRequest`). `null` se não dá para ler como JSON.
 */
async function bodyOf(req: PayloadRequest): Promise<Record<string, unknown> | null | undefined> {
  if (req.data) return req.data
  if (!req.clone) return undefined
  try {
    return (await req.clone().json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Envelope do endpoint `POST /:id/merge` do plugin (login com carrinho de convidado):
 * carrinho de convidado com qualquer transação (uma `failed` ainda pode ser aprovada
 * pelo webhook) ou já comprado, ou carrinho da conta já comprado, **não é juntado**:
 * 409 em pt-BR sem chamar o plugin, nada muda nos dois. Assim o Pix gerado como
 * convidado continua ligado só à compra dele, e o carrinho da conta não vira
 * "comprado" por um pagamento que não era dele. O provider do navegador trata o erro
 * e segue com o carrinho da conta. Só se olha para o carrinho de convidado com o
 * segredo certo (mesma regra do plugin); sem ele, o plugin responde 404 sem revelar
 * nada. Sem transação e não comprado → handler do plugin como sempre.
 */
const withRefusal = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  custom: { ...endpoint.custom, refuseMergeWithPayment: true },
  handler: async (req) => {
    // A junção não confere estoque (guardCartStock.ts): recusá-la deixaria os itens do
    // convidado órfãos; o pagamento confere de novo.
    req.context.cartMerge = true
    const body = await bodyOf(req)
    if (body === null) return refuse(400, UNREADABLE)
    const sourceID = body?.sourceCartID
    const sourceSecret = body?.sourceSecret
    const targetID = req.routeParams?.id
    // Sem login ou sem dados: o plugin responde 401/400.
    if (!req.user || !isID(sourceID) || typeof sourceSecret !== 'string' || !isID(targetID)) {
      return endpoint.handler(req)
    }
    const { payload } = req
    const source = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: { and: [{ id: { equals: sourceID } }, { secret: { equals: sourceSecret } }] },
      req,
    })
    if (!source) return endpoint.handler(req)
    if (source.purchasedAt) return refuse(409, REFUSED)
    const { totalDocs } = await payload.count({
      collection: 'transactions',
      where: { cart: { equals: source.id } },
      req,
    })
    if (totalDocs > 0) return refuse(409, REFUSED)
    // Carrinho da conta já comprado (o plugin somaria itens a uma compra feita).
    const purchasedTarget = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: {
        and: [
          { id: { equals: targetID } },
          { customer: { equals: req.user.id } },
          { purchasedAt: { exists: true } },
        ],
      },
      req,
    })
    if (purchasedTarget) return refuse(409, REFUSED)
    return endpoint.handler(req)
  },
})

/**
 * Endpoints da coleção `carts` do plugin com o envelope no de mescla. Para na subida
 * se o plugin não expuser `POST /:id/merge`: sem o envelope, a mescla voltaria a
 * apagar (ou tentar apagar) carrinho de convidado com pagamento.
 */
export function refuseMergeWithPayment(
  endpoints: CollectionConfig['endpoints'],
): CollectionConfig['endpoints'] {
  const merge = endpoints && endpoints.find((e) => e.path === '/:id/merge' && e.method === 'post')
  if (!endpoints || !merge) {
    throw new Error('Endpoint POST /:id/merge do plugin de e-commerce não encontrado em carts.')
  }
  return endpoints.map((e) => (e === merge ? withRefusal(e) : e))
}
