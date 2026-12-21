import {
  APIError,
  NotFound,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type PayloadRequest,
} from 'payload'

import { parseDbId } from '@/lib/dbId'
import { idOf } from '@/lib/product/stock'
import type { Cart } from '@/payload-types'
import { PURCHASED } from '@/payments/mercadopago/amount'

import { CART_BUSY, lockCartForClient } from './lockCart'
import { CART_ITEMS_LOCKED, canEditCart } from './lockCartEdits'

const ITEMS_LOCKED = 'Os itens do carrinho só mudam pelas rotas do carrinho.'

/**
 * Quem grava o carrinho sem estas recusas: o servidor pela Local API (a junção do login,
 * src/lib/cart/mergeGuestCart.ts; o seed; a liquidação grava direto no banco) e as 4 rotas de
 * item do plugin, que já travaram a linha e conferiram a compra (`lockCartEdits`).
 */
const trusted = (req: PayloadRequest) =>
  req.payloadAPI === 'local' || req.context[CART_ITEMS_LOCKED] === true

/**
 * A escrita do carrinho pela API (`PATCH /api/carts/:id`, a REST que o painel e o navegador
 * usam) trava a linha (`lockCart`) antes de o Payload ler o carrinho: nunca lê o carrinho antes de
 * uma compra que grava depois. Sem a trava, o `PATCH` lia o carrinho antes da compra e
 * regravava tudo (o `purchasedAt` vazio inclusive) depois dela: o carrinho pago voltava a ser
 * aberto, com os itens já pagos (P-1133). Comprado: 409 "já comprado", nada muda. Só trava quem
 * pode editar o carrinho (`canEditCart`, a regra de acesso do plugin); os outros recebem a recusa
 * do Payload sem segurar a linha de ninguém. Várias de uma vez (`PATCH /api/carts?where=`) não
 * passam: ninguém da loja usa, e cada carrinho precisaria da trava antes da leitura. Id fora do
 * formato do banco (`1.5`, `1e20`): 404, sem chegar ao banco (P-1729). A linha travada por outra
 * transação (a liquidação, uma edição) quase não é esperada (`CART_LOCK_WAIT_MS.api`): 409 "um de
 * cada vez", nada muda (P-1728).
 */
export const lockCartUpdate: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation !== 'update' || trusted(req)) return args
  const rawId = (args as { id?: number | string }).id
  if (rawId === undefined) throw new APIError(CART_BUSY, 403)
  const id = parseDbId(String(rawId))
  if (id === null) throw new NotFound(req.t)
  // O segredo do convidado onde a regra de acesso do plugin o lê (`hasCartSecretAccess`); o do
  // cabeçalho já foi copiado para o contexto (`cartSecretFromHeader`).
  const fromQuery = req.query?.secret
  const secret =
    typeof req.context.cartSecret === 'string'
      ? req.context.cartSecret
      : typeof fromQuery === 'string'
        ? fromQuery
        : ''
  if (!(await canEditCart(req, id, secret))) return args
  const cart = await lockCartForClient(req, id, 'api')
  if (cart === 'busy') throw new APIError(CART_BUSY, 409)
  if (!cart) {
    // `lockCart` não distingue: comprado → 409; apagado no meio → a resposta do Payload (404).
    const still = await req.payload.db.findOne<Cart>({
      collection: 'carts',
      where: { id: { equals: id } },
      req,
    })
    if (still) throw new APIError(PURCHASED, 409)
  }
  return args
}

/** Produto, variação e quantidade de cada linha, na ordem: o que o pagamento cobra. */
const linesOf = (items: unknown) =>
  JSON.stringify(
    Array.isArray(items)
      ? items.map((line: { product?: unknown; variant?: unknown; quantity?: unknown }) => [
          idOf(line?.product) ?? null,
          idOf(line?.variant) ?? null,
          line?.quantity ?? null,
        ])
      : items,
  )

/**
 * Pela API, carrinho comprado não muda (409, nem sem `items`), e os itens só mudam pelas 4 rotas
 * do plugin (403): elas conferem estoque e venda e travam a linha contra a liquidação. Vale para
 * o admin: o painel não edita itens (o carrinho é do cliente; o comprado é o registro da venda),
 * e salvar o formulário com os mesmos itens passa. O `originalDoc` já foi lido com a linha
 * travada (`lockCartUpdate`).
 */
export const guardCartItems: CollectionBeforeChangeHook = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || trusted(req)) return data
  if (originalDoc?.purchasedAt) throw new APIError(PURCHASED, 409)
  if (data.items !== undefined && linesOf(data.items) !== linesOf(originalDoc?.items ?? [])) {
    throw new APIError(ITEMS_LOCKED, 403)
  }
  return data
}
