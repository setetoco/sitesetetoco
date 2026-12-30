import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { clickSchema, type CheckoutAttempt } from '@/lib/checkout/contract'
import { cartOfUser } from '@/lib/checkout/ownedCart'
import { purchaseReference } from '@/lib/checkout/purchase'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { isMoneyIssue } from '@/lib/orderIssue'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { signedInGate } from '@/lib/rateLimit/route'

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
 * carrinho, logada (P-1152); carrinho de convidado (mesmo com o segredo) ou de outra conta → 404;
 * sem login → 401. Corpo inválido → 400. Só POST, sempre sem cache.
 */

const requestSchema = z.object({
  cartID: z.number().int().min(1).max(MAX_DB_ID),
  click: clickSchema,
})

/**
 * Tentativa que acabou sem cobrar: não responde pelo clique se o carrinho foi pago por outra. A
 * estornada depende da marca de dinheiro (abaixo).
 */
const CLOSED = new Set(['failed', 'cancelled', 'expired'])

const noStore = { 'Cache-Control': 'no-store' }
const fail = (status: number) => new Response(null, { status, headers: noStore })
const reply = (attempt: CheckoutAttempt) => Response.json(attempt, { headers: noStore })

/** O corpo conferido; `null` quando torto ou acima do teto. */
async function readRequest(request: Request) {
  try {
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return null
    const parsed = requestSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    // O limite conta depois do login (P-2078): o pedido sem conta não gasta a vez da cliente.
    const gate = await signedInGate(request, { ip: 'checkoutAttempt' }, fail)
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    const data = await readRequest(request)
    if (!data) return fail(400)
    const { cartID, click } = data
    const cart = await cartOfUser(payload, user.id, cartID)
    if (!cart) return fail(404)

    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      limit: 1,
      pagination: false,
      select: { mercadopago: true, paymentIssue: true, status: true },
      // A dona do carrinho já conferida (`cartOfUser`), e a consulta é só dele.
      overrideAccess: true,
      where: { and: [{ cart: { equals: cart.id } }, { checkoutClick: { equals: click } }] },
    })
    const mine = docs[0]
    const reference = mine?.mercadopago?.reference
    // Fechada sem cobrança (recusada, cancelada, vencida, estornada) e o carrinho pago por outra:
    // vale a Confirmação da paga (decisão do dono), não o fim deste clique. A estornada que voltou a
    // aprovada (a marca de dinheiro) segue a dela: o 2º pagamento não some da tela.
    const ended =
      CLOSED.has(mine?.status ?? '') ||
      (mine?.status === 'refunded' && !isMoneyIssue(mine.paymentIssue))
    const closed = ended && !!cart.purchasedAt
    if (reference && !closed) return reply({ estado: 'encontrada', reference })

    if (cart.purchasedAt) {
      const paidReference = await purchaseReference(payload, cart.id)
      if (paidReference) return reply({ estado: 'comprado', reference: paidReference })
    }
    return reply({ estado: 'nenhuma' })
  } catch (error) {
    // Banco fora: só o nome e o código do erro, nada do cliente.
    console.error('Tentativa do clique: falhou', safeErrorFields(error))
    return fail(503)
  }
}
