import { z } from 'zod'

import { checkoutStatusReader, MP_UNANSWERED } from '@/lib/checkout/status'
import { cardPaused } from '@/lib/rateLimit/cardRefusals'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { signedInGate } from '@/lib/rateLimit/route'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * Estado da compra (spec do checkout, Servidor 7): `GET /checkout/estado?ref=<uuid>`
 * → `CheckoutStatus`, só para a conta dona da compra (D-0093). A referência é o UUID da
 * tentativa: sem login → 401, antes de ler a referência, exista a tentativa ou não; fora do
 * formato → 400; sem tentativa ou de outra conta → o mesmo 404; o Pix pendente com a leitura do
 * MP falhando ou no ar → 503, o "não sei" que a tela segue conferindo (P-2487). Sempre sem cache.
 * O cartão recusado com o cartão desta conta (ou deste IP) pausado agora pelo teto de recusas:
 * `cartaoPausado: true`, sem o prazo (D-0054). É a recusa tardia, no desafio do 3DS ou na análise,
 * que pausa sem a resposta do "Pagar": a tela mostra a frase da pausa, nunca "tente outro cartão".
 */

const refSchema = z.uuid()
const noStore = { 'Cache-Control': 'no-store' }
const empty = (status: number) => new Response(null, { status, headers: noStore })

// Uma janela de leituras no MP por processo: vale entre os pedidos.
const readStatus = checkoutStatusReader({ gateway: mercadoPagoGateway, now: Date.now })

export async function GET(request: Request): Promise<Response> {
  try {
    // Os limites contam depois do login (P-2078), também por conta: cada tentativa da conta pode
    // ler o MP. Com o banco fora, lança (503): a tela segue conferindo, em vez de mandar
    // entrar quem está logada. Sem login → 401, com a referência no formato ou não. De outro
    // site, 403 antes da conta: o cookie Lax vai num GET de navegação vinda de fora, que gastaria
    // a vez da cliente.
    const gate = await signedInGate(
      request,
      { ip: 'checkoutStatus', account: 'checkoutStatusAccount', foreignSite: true },
      empty,
    )
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    const ref = refSchema.safeParse(new URL(request.url).searchParams.get('ref'))
    if (!ref.success) return empty(400)
    const status = await readStatus(payload, ref.data, user.id)
    if (!status) return empty(404)
    // A falha da leitura já foi ao log no leitor.
    if (status === MP_UNANSWERED) return empty(503)
    // A leitura que falha deixa sem a marca e vai ao log (`cardPaused`): a recusa segue dita.
    const pausedNow =
      status.estado === 'recusado' &&
      status.forma === 'card' &&
      !(await cardPaused(payload, request.headers, user.id)).ok
    return Response.json(pausedNow ? { ...status, cartaoPausado: true } : status, {
      headers: noStore,
    })
  } catch (error) {
    // Banco fora: só o nome e o código do erro, nada da compra.
    console.error('Estado da compra: falhou', safeErrorFields(error))
    return empty(503)
  }
}
