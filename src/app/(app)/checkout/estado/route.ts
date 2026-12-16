import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { checkoutStatusReader } from '@/lib/checkout/status'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { limitRoute } from '@/lib/rateLimit/route'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * Estado da compra (spec do checkout, Servidor 7): `GET /checkout/estado?ref=<uuid>`
 * → `CheckoutStatus`. A referência é o UUID da tentativa (não se adivinha): fora do
 * formato → 400; sem tentativa → 404. Sempre sem cache.
 */

const refSchema = z.uuid()
const noStore = { 'Cache-Control': 'no-store' }
const empty = (status: number) => new Response(null, { status, headers: noStore })

// Uma janela de leituras no MP por processo: vale entre os pedidos.
const readStatus = checkoutStatusReader({ gateway: mercadoPagoGateway, now: Date.now })

export async function GET(request: Request): Promise<Response> {
  const limited = await limitRoute('checkoutStatus', request)
  if (limited) return limited
  const ref = refSchema.safeParse(new URL(request.url).searchParams.get('ref'))
  if (!ref.success) return empty(400)
  try {
    const payload = await getPayload({ config: configPromise })
    const status = await readStatus(payload, ref.data)
    if (!status) return empty(404)
    return Response.json(status, { headers: noStore })
  } catch (error) {
    // Banco fora: só o nome e o código do erro, nada da compra.
    console.error('Estado da compra: falhou', safeErrorFields(error))
    return empty(503)
  }
}
