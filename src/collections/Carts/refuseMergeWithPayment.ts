import { APIError, type CollectionConfig, type Endpoint, type PayloadRequest } from 'payload'

import { cleanError } from '@/lib/safeErrorFields'

import type { Cart, Transaction } from '@/payload-types'

import { bodyOf } from './requestBody'

const REFUSED = 'Este carrinho tem um pagamento registrado e não foi juntado ao da sua conta.'
const UNREADABLE = 'Não foi possível ler os dados do carrinho.'

type ID = number | string
const isID = (v: unknown): v is ID => typeof v === 'number' || (typeof v === 'string' && v !== '')
const refuse = (status: number, message: string) =>
  Response.json({ success: false, message }, { status })

/**
 * Tentativas que recusam a junção: as que ainda podem cobrar (pendente, sendo liquidada, ou
 * `failed`, que o MP pode aprovar tarde) e a paga. A liquidação marca o carrinho comprado na
 * mesma transação em que a tentativa vira paga (D-0049); paga num carrinho aberto é estado que
 * não deveria existir, e juntar levaria à conta o que já foi pago.
 */
const REFUSING: Transaction['status'][] = ['pending', 'processing', 'failed', 'succeeded']

/**
 * Envelope do endpoint `POST /:id/merge` do plugin (login com carrinho de convidado):
 * carrinho de convidado com tentativa que ainda pode cobrar ou paga (`REFUSING`) ou já comprado,
 * ou carrinho da conta já comprado, **não é juntado**: 409 em pt-BR sem chamar o plugin,
 * nada muda nos dois. Assim o Pix gerado como convidado continua ligado só à compra dele, e
 * o carrinho da conta não vira "comprado" por um pagamento que não era dele. O provider do
 * navegador trata o erro e segue com o carrinho da conta. Só se olha para o carrinho de
 * convidado com o segredo certo (mesma regra do plugin); sem ele, o plugin responde 404 sem
 * revelar nada.
 * Carrinho com histórico (D-0049): com tentativas só encerradas (cancelada, vencida), os
 * itens entram na conta como os de qualquer carrinho aberto. O plugin não consegue apagar o de
 * convidado (tem histórico de pagamento) e engole a falha: o envelope o esvazia, para os itens
 * não ficarem em dois carrinhos.
 */
const withRefusal = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  custom: { ...endpoint.custom, refuseMergeWithPayment: true },
  handler: async (req) => {
    try {
      return await merge(endpoint, req)
    } catch (error) {
      // Falha do banco: a mensagem dela traz o segredo do carrinho de convidado (P-1120). Erro
      // do Payload (404, 403, validação) segue como está: o texto dele não tem dado.
      if (error instanceof APIError) throw error
      throw cleanError('Carrinho: falha ao juntar ao da conta', error)
    }
  },
})

/** A junção com as recusas (`withRefusal`). */
async function merge(endpoint: Endpoint, req: PayloadRequest): Promise<Response> {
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
  const refusing = await payload.count({
    collection: 'transactions',
    where: { and: [{ cart: { equals: source.id } }, { status: { in: REFUSING } }] },
    req,
  })
  if (refusing.totalDocs > 0) return refuse(409, REFUSED)
  const history = await payload.count({
    collection: 'transactions',
    where: { cart: { equals: source.id } },
    req,
  })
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
  const response = await endpoint.handler(req)
  if (response.ok && history.totalDocs > 0) {
    await payload.db.updateOne({
      collection: 'carts',
      where: { id: { equals: source.id } },
      data: { items: [], subtotal: 0 },
    })
  }
  return response
}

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
