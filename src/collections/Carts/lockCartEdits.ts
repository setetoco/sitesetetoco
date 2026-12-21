import {
  APIError,
  commitTransaction,
  initTransaction,
  killTransaction,
  NotFound,
  type CollectionConfig,
  type Endpoint,
  type PayloadRequest,
  type Where,
} from 'payload'

import { checkRole } from '@/access/utilities'
import { parseDbId } from '@/lib/dbId'
import { cleanError } from '@/lib/safeErrorFields'
import type { Cart } from '@/payload-types'
import { PURCHASED } from '@/payments/mercadopago/amount'

import { takeCartTurn } from './cartQueue'
import { CART_BUSY, lockCartForClient } from './lockCart'
import { bodyOf } from './requestBody'

/**
 * As rotas do plugin que leem o carrinho e regravam a lista de itens inteira. A junção do login
 * não passa por aqui: a do plugin foi tirada (`withoutPluginMerge.ts`), e a da loja
 * (`POST /conta/carrinho`, src/lib/cart/mergeGuestCart.ts) trava os carrinhos ela mesma.
 */
const EDITS = ['/:id/add-item', '/:id/remove-item', '/:id/update-item', '/:id/clear']

/**
 * A edição do cliente com a linha do carrinho travada (`lockCart`) do começo ao commit, numa
 * transação do banco. As rotas do plugin leem o carrinho e regravam a lista inteira, em dois
 * passos: sem a trava, o pagamento que compra o carrinho (`settle.ts`) no meio deles teria
 * comprado uma lista que a edição muda depois. Com ela, quem chega depois espera e lê o
 * carrinho já gravado. Carrinho já comprado (antes ou enquanto esperava): 409 "já comprado",
 * nada muda (o plugin não confere; D-0049); apagado no meio: a resposta do plugin. Resposta de erro ou exceção: nada gravado.
 */
const withCartLock = (endpoint: Endpoint): Endpoint => ({
  ...endpoint,
  handler: async (req) => {
    try {
      return await locked(endpoint, req)
    } catch (error) {
      // Falha do banco: a mensagem dela traz o segredo do carrinho (P-1120). Erro do Payload
      // (404, 403, validação) segue como está: o texto dele não tem dado.
      if (error instanceof APIError) throw error
      throw cleanError('Carrinho: falha ao editar os itens', error)
    }
  },
})

/**
 * Marca, no `req.context`, que a lista de itens está sendo regravada por uma destas rotas, com
 * a linha travada. Sem ela, a escrita da API não muda `items` (`guardCartUpdate.ts`).
 */
export const CART_ITEMS_LOCKED = 'cartItemsLocked'

/**
 * Se quem pede pode editar o carrinho `id`, pela mesma regra de acesso do plugin: o admin, o
 * dono logado OU o segredo do convidado (vazio não conta). Lido sem travar, na transação do `req`
 * se houver (no `PATCH`, o Payload já a abriu: sem pedir outra conexão ao pool): quem não pode
 * recebe a resposta do Payload sem segurar a linha de ninguém.
 */
export async function canEditCart(
  req: PayloadRequest,
  id: number | string,
  secret: string,
): Promise<boolean> {
  const admin = checkRole(['admin'], req.user)
  const who: Where[] = [
    ...(secret ? [{ secret: { equals: secret } }] : []),
    ...(req.user ? [{ customer: { equals: req.user.id } }] : []),
  ]
  if (!admin && who.length === 0) return false
  const mine = await req.payload.db.findOne<Cart>({
    collection: 'carts',
    where: { and: [{ id: { equals: id } }, ...(admin ? [] : [{ or: who }])] },
    req,
  })
  return !!mine
}

/** A edição recusada sem mexer em nada: o carrinho está sendo mexido agora (P-1728). */
const busy = () => Response.json({ success: false, message: CART_BUSY }, { status: 409 })

/**
 * A edição com a trava (`withCartLock`). O id só como o banco o grava (`parseDbId`): um "+1" ou
 * "01" achava o mesmo carrinho no plugin, mas passava sem a trava (P-1729); agora é 404. Quem pode
 * editar espera a vez na fila do carrinho (`takeCartTurn`), sem conexão do banco, e só então
 * espera a linha, com prazo (`lockCartForClient`). Fila cheia ou prazo passado: 409 "um de cada
 * vez", nada muda, e a tela relê o carrinho.
 */
async function locked(endpoint: Endpoint, req: PayloadRequest): Promise<Response> {
  const id = parseDbId(req.routeParams?.id)
  if (id === null) throw new NotFound(req.t)
  // Só quem pode editar o carrinho chega à fila e à trava (`canEditCart`); o segredo do
  // convidado vem no corpo, como o provider o manda; senão no cabeçalho ou na URL.
  const body = await bodyOf(req)
  const fromBody = typeof body?.secret === 'string' ? body.secret : ''
  const query = req.query?.secret
  const secret =
    fromBody || req.headers?.get('x-cart-secret') || (typeof query === 'string' ? query : '')
  if (!(await canEditCart(req, id, secret))) return endpoint.handler(req)
  const release = await takeCartTurn(String(id))
  if (!release) return busy()
  try {
    return await lockedTurn(endpoint, req, id)
  } finally {
    release()
  }
}

/** A edição na vez dela, numa transação com a linha travada até o commit. */
async function lockedTurn(endpoint: Endpoint, req: PayloadRequest, id: number): Promise<Response> {
  const shouldCommit = await initTransaction(req)
  try {
    const cart = await lockCartForClient(req, id, 'edit')
    if (cart === 'busy') {
      if (shouldCommit) await killTransaction(req)
      return busy()
    }
    if (!cart) {
      // `lockCart` não distingue: comprado → "já comprado"; apagado no meio → a resposta do
      // plugin, a mesma de qualquer id que não existe.
      const still = await req.payload.db.findOne<Cart>({
        collection: 'carts',
        where: { id: { equals: id } },
        req,
      })
      if (shouldCommit) await killTransaction(req)
      if (!still) return endpoint.handler(req)
      return Response.json({ success: false, message: PURCHASED }, { status: 409 })
    }
    // Só daqui em diante, com a linha travada, a regravação dos itens passa (`guardCartUpdate`).
    req.context[CART_ITEMS_LOCKED] = true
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
}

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
