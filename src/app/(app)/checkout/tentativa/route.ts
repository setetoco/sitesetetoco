import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { clickSchema, type CheckoutAttempt } from '@/lib/checkout/contract'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { DOUBLE_PAYMENT } from '@/lib/orderIssue'
import { limitRoute } from '@/lib/rateLimit/route'
import type { Cart } from '@/payload-types'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * O "Conferir" do cartão depois de um "Pagar" sem resposta (G10a-2, decisões do dono de 06 e
 * 07/12/2026): `POST /checkout/tentativa` com `{ cartID, click }`. O clique da tela
 * vem antes de tudo (uma tentativa de outro clique, como uma recusa de antes, nunca responde
 * por ele; um cartão deste clique ainda em cobrança nunca fica escondido):
 * - a tentativa daquele clique no carrinho → `{ estado: 'encontrada', reference }` (a tela a
 *   acompanha pelo estado da compra), salvo se ela já acabou sem cobrar e o carrinho foi pago
 *   por outra (aí, `comprado`);
 * - nada do clique e o carrinho já pago (ex.: o Pix aprovado; decisão do dono de 07/12/2026)
 *   → `{ estado: 'comprado', reference }`, a da tentativa que comprou o carrinho (a que não é
 *   pagamento em dobro): a tela vai à Confirmação dela, nunca a "não encontramos";
 * - senão → `{ estado: 'nenhuma' }`. O pedido do clique pode ainda estar no servidor, antes
 *   de criar a tentativa: a tela segue perguntando até o prazo do clique (`attemptCheck.ts`),
 *   e o servidor não a cria depois dele (`ATTEMPT_CUTOFF_MS`, D-0049).
 * Nada do pagador nem do cartão. Mesmo acesso da rota do Pix aberto: só a conta dona do
 * carrinho, logada (P-1152); carrinho de convidado (mesmo com o segredo), de outra conta, ou sem
 * login → 404. Corpo inválido → 400. Só POST, sempre sem cache.
 */

const requestSchema = z.object({
  cartID: z.number().int().min(1).max(MAX_DB_ID),
  click: clickSchema,
})

/** Tentativa que acabou sem cobrar: não responde pelo clique se o carrinho foi pago por outra. */
const CLOSED = new Set(['failed', 'cancelled', 'expired'])

const noStore = { 'Cache-Control': 'no-store' }
const fail = (status: number) => new Response(null, { status, headers: noStore })
const reply = (attempt: CheckoutAttempt) => Response.json(attempt, { headers: noStore })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('checkoutAttempt', request)
  if (limited) return limited
  let body: unknown
  try {
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return fail(400)
    body = JSON.parse(text)
  } catch {
    return fail(400)
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) return fail(400)
  const { cartID, click } = parsed.data

  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })
    // Só a conta dona do carrinho (P-1152): sem login, carrinho de convidado ou de outra conta,
    // o mesmo 404. Um `secret` no corpo fica de fora (o esquema não o lê).
    if (!user) return fail(404)
    const cart = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: {
        and: [{ id: { equals: cartID } }, { customer: { equals: user.id } }],
      },
    })
    if (!cart) return fail(404)

    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      limit: 1,
      pagination: false,
      select: { mercadopago: true, status: true },
      where: { and: [{ cart: { equals: cart.id } }, { checkoutClick: { equals: click } }] },
    })
    const mine = docs[0]
    const reference = mine?.mercadopago?.reference
    // Fechada sem cobrança (recusada, cancelada, vencida) e o carrinho pago por outra: vale a
    // Confirmação da paga (decisão do dono), não a recusa deste clique.
    const closed = CLOSED.has(mine?.status ?? '') && !!cart.purchasedAt
    if (reference && !closed) return reply({ estado: 'encontrada', reference })

    // O `purchasedAt` e a tentativa paga são gravados juntos (`settlePayment`, uma transação
    // de banco). Só uma tentativa compra o carrinho (D-0049); as outras pagas são em dobro.
    if (cart.purchasedAt) {
      const paid = await payload.find({
        collection: 'transactions',
        depth: 0,
        limit: 1,
        pagination: false,
        select: { mercadopago: true },
        // A 1ª criada; no empate, o menor id.
        sort: ['createdAt', 'id'],
        where: {
          and: [
            { cart: { equals: cart.id } },
            { status: { equals: 'succeeded' } },
            // No adaptador do Postgres, o `not_equals` inclui o vazio (o pedido sem problema).
            { 'order.stockIssue': { not_equals: DOUBLE_PAYMENT } },
          ],
        },
      })
      const paidReference = paid.docs[0]?.mercadopago?.reference
      if (paidReference) return reply({ estado: 'comprado', reference: paidReference })
    }
    return reply({ estado: 'nenhuma' })
  } catch (error) {
    // Banco fora: só o nome e o código do erro, nada do cliente.
    console.error('Tentativa do clique: falhou', safeErrorFields(error))
    return fail(503)
  }
}
