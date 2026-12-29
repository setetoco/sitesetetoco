import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { checkRole } from '@/access/utilities'
import { ACCOUNT_MESSAGES, accountBody, accountFail } from '@/lib/auth/accountRoute'
import { CART_MESSAGES, mergeGuestCart } from '@/lib/cart/mergeGuestCart'
import { parseDbId } from '@/lib/dbId'
import { limitRoute } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { signedInUser } from '@/lib/auth/signedInUser'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/carrinho` com `{ cartID, secret }` (o carrinho de convidado deste aparelho),
 * logada, logo depois do login: junta-o ao carrinho da conta (`mergeGuestCart`).
 * - 200 `{ ok, cartID, adjusted }`: `cartID` é o carrinho da conta agora; `adjusted`, algo do
 *   convidado não entrou inteiro (estoque, fora de venda, teto de produtos).
 * - 404: id ou segredo que não casam, ou conta que não compra (a mesma resposta para todos); 409: o convidado tem
 *   pagamento registrado, nada muda. O navegador segue com o carrinho da conta.
 */
const schema = z.object({
  cartID: z.union([z.number().int(), z.string()]).transform((id, ctx) => {
    const parsed = parseDbId(String(id))
    if (parsed === null) ctx.addIssue({ code: 'custom', message: 'id' })
    return parsed ?? 0
  }),
  secret: z.string().min(1).max(200),
})

const noStore = { 'Cache-Control': 'no-store' }

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('cartJoin', request)
  if (limited) return limited
  const body = await accountBody(request, schema)
  if (!body) return accountFail(400, ACCOUNT_MESSAGES.invalid)
  try {
    const payload = await getPayload({ config: configPromise })
    // Lança com o banco fora (503 abaixo): o `auth` do Payload, sozinho, diria "sem login".
    const user = await signedInUser(payload, request.headers)
    if (!user) return accountFail(401, ACCOUNT_MESSAGES.login)
    // A conta que não compra (o admin; `buyerOf`) não recebe carrinho: o mesmo 404 do resto.
    if (!checkRole(['customer'], user)) return accountFail(404, CART_MESSAGES.notFound)
    const result = await mergeGuestCart(payload, user, body.cartID, body.secret)
    if (result.status === 'notFound') return accountFail(404, CART_MESSAGES.notFound)
    if (result.status === 'refused') return accountFail(409, CART_MESSAGES.refused)
    return Response.json(
      { ok: true, cartID: result.cartID, adjusted: result.adjusted },
      { headers: noStore },
    )
  } catch (error) {
    // Só o nome e o código do erro: a mensagem do banco repete o segredo do carrinho (P-1120).
    console.error('Carrinho: falha ao juntar ao da conta', safeErrorFields(error))
    return accountFail(503, ACCOUNT_MESSAGES.unavailable)
  }
}
