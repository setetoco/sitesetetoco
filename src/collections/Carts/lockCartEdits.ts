import {
  commitTransaction,
  initTransaction,
  killTransaction,
  type CollectionConfig,
  type Endpoint,
} from 'payload'

import type { Cart } from '@/payload-types'

import { lockCart } from './lockCart'
import { bodyOf } from './requestBody'

/**
 * As rotas do plugin que leem o carrinho e regravam a lista de itens inteira. A junção do
 * login (`/:id/merge`) fica fora: o plugin engole a falha ao apagar o carrinho de origem, e o
 * Payload desfaz com ela a transação inteira; numa transação compartilhada, a junção sairia
 * "certa" sem nada gravado (revisão de pagamento, 07/12/2026).
 */
const EDITS = ['/:id/add-item', '/:id/remove-item', '/:id/update-item', '/:id/clear']

/**
 * A edição do cliente com a linha do carrinho travada (`lockCart`) do começo ao commit, numa
 * transação do banco. As rotas do plugin leem o carrinho e regravam a lista inteira, em dois
 * passos: sem a trava, o pagamento que tira do carrinho o que foi pago (`settle.ts`) no meio
 * deles seria desfeito pela gravação da lista lida antes (decisão do dono, 07/12/2026: as duas
 * mudanças ficam). Com ela, quem chega depois espera e lê o carrinho já gravado. Resposta de
 * erro ou exceção: nada gravado. Carrinho já comprado ou que não existe: a trava não acha a
 * linha, e o plugin responde como sempre.
 */
const withCartLock = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  handler: async (req) => {
    const id = req.routeParams?.id
    if (typeof id !== 'string' || !/^\d+$/.test(id)) return endpoint.handler(req)
    // Só quem pode editar o carrinho chega à trava: o convidado com o segredo (o provider do
    // plugin o manda no corpo; o cabeçalho também vale) ou o dono logado. Os outros recebem a
    // resposta do plugin sem segurar a linha de ninguém.
    const body = await bodyOf(req)
    const secret =
      typeof body?.secret === 'string' ? body.secret : (req.headers?.get('x-cart-secret') ?? null)
    if (!secret && !req.user) return endpoint.handler(req)
    const mine = await req.payload.db.findOne<Cart>({
      collection: 'carts',
      where: {
        and: [
          { id: { equals: id } },
          secret ? { secret: { equals: secret } } : { customer: { equals: req.user!.id } },
        ],
      },
    })
    if (!mine) return endpoint.handler(req)
    const shouldCommit = await initTransaction(req)
    try {
      await lockCart(req, id)
      const response = await endpoint.handler(req)
      if (shouldCommit) {
        if (response.ok) await commitTransaction(req)
        else await killTransaction(req)
      }
      return response
    } catch (error) {
      if (shouldCommit) await killTransaction(req)
      throw error
    }
  },
})

/**
 * Endpoints da coleção `carts` com a trava nas rotas que mexem nos itens. Para na subida se o
 * plugin não expuser alguma delas: sem a trava, o pagamento e a edição ao mesmo tempo
 * perderiam uma das mudanças.
 */
export function lockCartEdits(
  endpoints: CollectionConfig['endpoints'],
): CollectionConfig['endpoints'] {
  const list = endpoints || []
  for (const path of EDITS) {
    if (!list.some((e) => e.path === path && e.method === 'post')) {
      throw new Error(`Endpoint POST ${path} do plugin de e-commerce não encontrado em carts.`)
    }
  }
  return list.map((e) => (EDITS.includes(e.path) && e.method === 'post' ? withCartLock(e) : e))
}
