import { createLocalReq } from 'payload'
import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import type { CheckoutPrevious } from '@/lib/checkout/contract'
import { cartOfUser } from '@/lib/checkout/ownedCart'
import { purchaseReference } from '@/lib/checkout/purchase'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { firstInSeconds } from '@/lib/rateLimit'
import { signedInGate } from '@/lib/rateLimit/route'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { queuedPaymentWork } from '@/payments/jobs/queued'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'
import { sourceContext } from '@/payments/mercadopago/history'
import {
  checkPreviousAttempts,
  type PreviousCheck,
  previousAttemptsOf,
} from '@/payments/mercadopago/initiate/previousAttempts'
import type { Cart } from '@/payload-types'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * O pagamento anterior (P-1112, opção 1 do dono): `POST /checkout/anterior` com `{ cartID }`,
 * depois do 503 `conferindo_anterior` do pagamento ("Estamos conferindo seu pagamento anterior").
 * Nunca cobra nem cancela Pix; grava só o que o Mercado Pago confirma (`checkPreviousAttempts`).
 * Responde `CheckoutPrevious`:
 * - o carrinho já comprado → `{ estado: 'comprado', reference }`, a tentativa que o comprou (a tela
 *   vai à Confirmação dela);
 * - senão, as tentativas que o pagamento confere antes de cobrar (`previousAttemptsOf`) lidas no
 *   Mercado Pago (`checkPreviousAttempts`): o aprovado vira pedido só pelo `settlePayment` (o mesmo
 *   caminho do webhook) → `comprado`; ainda pode cobrar, ou na dúvida (leitura que falhou, resposta
 *   ambígua: o "Pagar" também recusaria) → `{ estado: 'conferindo' }`; senão, `{ estado: 'livre' }`.
 *   A nova demais para a leitura, ou sendo liquidada (`waiting`), pode ter cobrado: `conferindo`.
 *   Comprado durante a leitura (o aviso do MP chegou antes), também antes da leitura das
 *   tentativas → `comprado`. A liquidação daqui pôs trabalho na fila → ela é adiantada depois da
 *   resposta (`kickPaymentQueue`).
 * No Mercado Pago, no máximo 1 leitura a cada 10 s por carrinho (`previousRead`, a tabela dos
 * limites: vale para todos os servidores e abas). Na vez de outra leitura, `conferindo`, sem ler
 * nem as tentativas no banco (a tela pergunta de novo em 5 s); na sua vez, sem tentativa a conferir
 * nem à espera, `livre`.
 * Mesmo acesso das rotas irmãs: só a conta dona do carrinho, logada (P-1152); carrinho de
 * convidado (mesmo com o segredo) ou de outra conta → 404; sem login → 401. De outro site
 * (`fromForeignSite`: a rota grava só com o cookie) → 403. Corpo inválido → 400. Banco fora → 503.
 * Só POST, sempre sem cache. No log, só ids.
 */

const requestSchema = z.object({
  cartID: z.number().int().min(1).max(MAX_DB_ID),
})

const noStore = { 'Cache-Control': 'no-store' }
const fail = (status: number) => new Response(null, { status, headers: noStore })
const reply = (previous: CheckoutPrevious) => Response.json(previous, { headers: noStore })

/** O `cartID` do corpo conferido; `null` quando torto ou acima do teto. */
async function cartIDOf(request: Request): Promise<number | null> {
  try {
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return null
    const parsed = requestSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data.cartID : null
  } catch {
    return null
  }
}

export async function POST(request: Request): Promise<Response> {
  // Só para o log da falha: o id que o corpo trouxe.
  let cartID: number | null = null
  try {
    // Os limites contam depois do login e da origem (P-2078); por conta também, porque cada
    // carrinho da conta pode ler o MP.
    const gate = await signedInGate(
      request,
      { ip: 'checkoutPrevious', account: 'checkoutPreviousAccount', foreignSite: true },
      fail,
    )
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    cartID = await cartIDOf(request)
    if (cartID === null) return fail(400)
    const cart = await cartOfUser(payload, user.id, cartID)
    if (!cart) return fail(404)

    /** O carrinho comprado: a Confirmação da tentativa que o comprou. Sem ela, nada a esperar. */
    const purchased = async () => {
      const reference = await purchaseReference(payload, cart.id)
      return reply(reference ? { estado: 'comprado', reference } : { estado: 'livre' })
    }
    if (cart.purchasedAt) return await purchased()
    /**
     * O aviso do MP pode ter comprado o carrinho depois da leitura acima (a tentativa já não está
     * pendente, ou a liquidação daqui deu "já liquidado"): relido, a Confirmação, nunca "não foi
     * concluído". Senão, `estado`.
     */
    const unlessPurchased = async (estado: 'conferindo' | 'livre') => {
      const now = await payload.db.findOne<Cart>({
        collection: 'carts',
        where: { id: { equals: cart.id } },
      })
      return now?.purchasedAt ? await purchased() : reply({ estado })
    }

    // Outra leitura deste carrinho há menos de 10 s: a tentativa segue a conferir. Antes da lista
    // das tentativas: na vez de outra, nem o banco é lido (a tela pergunta de novo em instantes).
    if (!(await firstInSeconds(payload, 'previousRead', `carrinho:${cart.id}`))) {
      return reply({ estado: 'conferindo' })
    }
    const req = await createLocalReq({ context: sourceContext('estado') }, payload)
    const attempts = await previousAttemptsOf(req, cart.id)
    const { open, closed, held, waiting } = attempts
    if (open.length + closed.length + held.length === 0) {
      return await unlessPurchased(waiting ? 'conferindo' : 'livre')
    }

    let checked: PreviousCheck
    try {
      checked = await checkPreviousAttempts(req, mercadoPagoGateway(), attempts)
    } catch (error) {
      // Access Token ausente ou falha fora das leituras: na dúvida, `conferindo` (o "Pagar"
      // também recusaria; a tela pergunta de novo).
      console.error('Pagamento anterior: a conferência falhou', {
        cartID: cart.id,
        ...safeErrorFields(error),
      })
      checked = 'conferindo'
    }
    // A liquidação daqui pôs trabalho na fila (os outros Pix do carrinho, o aviso ao dono):
    // adianta a fila depois da resposta.
    if (queuedPaymentWork(req)) kickPaymentQueue(payload)
    if (checked === 'comprado') return await purchased()
    return await unlessPurchased(waiting ? 'conferindo' : checked)
  } catch (error) {
    // Banco fora: só o id do carrinho e o nome e o código do erro, nada do cliente.
    console.error('Pagamento anterior: falhou', {
      cartID,
      ...safeErrorFields(error),
    })
    return fail(503)
  }
}
