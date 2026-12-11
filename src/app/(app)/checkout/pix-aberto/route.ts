import configPromise from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { shippingDays } from '@/lib/checkout/shippingCharge'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'
import { limitRoute } from '@/lib/rateLimit/route'
import { cartCharge, PaymentError } from '@/payments/mercadopago/amount'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'
import { sourceContext } from '@/payments/mercadopago/history'
import { cancelPix } from '@/payments/mercadopago/initiate/previousAttempts'
import { amountMatches, sameReference } from '@/payments/mercadopago/settle'
import type { Cart } from '@/payload-types'

/**
 * Reabrir o Pix pendente (spec do checkout, Servidor 8): `POST /checkout/pix-aberto`
 * com `{ cartID, secret?, email, contact, delivery, shipping: { service, seenCents, seenMaxDays? } }`,
 * sem CPF. O servidor refaz a impressão do checkout (`checkoutFingerprint`) com os
 * itens e preços do banco e o frete gravado na tentativa; Pix pendente no MP,
 * dentro da validade, com a mesma impressão e o frete que a tela mostra
 * (`seenCents` igual ao gravado: o QR nunca cobra outro total que o do resumo; `seenMaxDays`, o
 * prazo máximo que a tela mostra, não maior que o gravado: o QR nunca promete um prazo menor que
 * o da tela; decisão do dono, 07/12/2026) →
 * `{ reference, pix, days }` (`pix.totalCents`: o valor desta tentativa, para o QR dizer o
 * que ele cobra; `days`: o prazo gravado nela, para o resumo mostrar o deste Pix); senão `{ reference: null }` (a tela segue para um
 * pagamento novo, que confere o frete e cancela este).
 * Carrinho de convidado só com o segredo certo; de conta, só o dono logado; senão
 * 404. Só POST, sempre sem cache.
 */

const SHIPPING_KEYS = SHIPPING_SERVICES.map((s) => s.key)
/** O segredo do plugin tem 40 caracteres; acima disso é corpo forjado. */
const SECRET_MAX = 200

const requestSchema = z.object({
  cartID: z.number().int().min(1).max(MAX_DB_ID),
  secret: z.string().min(1).max(SECRET_MAX).optional(),
  email: z.email(),
  contact: contactSchema,
  delivery: deliverySchema,
  shipping: z.object({
    service: z.enum(SHIPPING_KEYS),
    seenCents: z.number().int().nonnegative(),
    // Sem ele (página de antes), só o serviço e o valor são conferidos.
    seenMaxDays: z.number().int().nonnegative().optional(),
  }),
})

const noStore = { 'Cache-Control': 'no-store' }
const none = (status = 200) => Response.json({ reference: null }, { status, headers: noStore })

export async function POST(request: Request): Promise<Response> {
  const limited = await limitRoute('pixOpen', request)
  if (limited) return limited
  let body: unknown
  try {
    // O maior pedido válido (endereço e contato no limite) cabe com folga no teto.
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return none(400)
    body = JSON.parse(text)
  } catch {
    return none(400)
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) return none(400)
  const { cartID, secret, contact, delivery } = parsed.data

  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })
    // Mesma regra do plugin: convidado pelo segredo, conta pelo dono logado.
    if (!secret && !user) return none(404)
    const cart = await payload.db.findOne<Cart>({
      collection: 'carts',
      where: {
        and: [
          { id: { equals: cartID } },
          secret ? { secret: { equals: secret } } : { customer: { equals: user!.id } },
        ],
      },
    })
    if (!cart) return none(404)

    // A tentativa mais nova com QR mostrado; as anteriores o pagamento novo cancela.
    const { docs } = await payload.find({
      collection: 'transactions',
      depth: 0,
      limit: 1,
      pagination: false,
      sort: '-createdAt',
      where: {
        and: [
          { cart: { equals: cart.id } },
          { status: { equals: 'pending' } },
          { 'mercadopago.paymentMethodId': { equals: 'pix' } },
          { 'mercadopago.paymentId': { exists: true } },
        ],
      },
    })
    const tx = docs[0]
    const shipping = tx?.shipping
    const { reference, paymentId } = tx?.mercadopago ?? {}
    if (
      !tx?.checkoutFingerprint ||
      !reference ||
      !paymentId ||
      !shipping ||
      shipping.minDays == null ||
      shipping.maxDays == null
    ) {
      return none()
    }
    /**
     * O Pix que não bate mais com o checkout da tela (carrinho, preço, endereço, contato,
     * e-mail ou frete mudaram): cancelado no MP agora, não só deixado de lado, porque o QR
     * antigo pode estar aberto no app do banco e cobraria o checkout de antes (decisão A do
     * dono, 07/12/2026). Pago no instante do cancelamento, vira pedido (`cancelPix`); o
     * cancelamento que falha vai ao log (o alerta, se o Pix segue pagável), e o pagamento novo
     * tenta de novo.
     */
    const stale = async () => {
      const client = mercadoPagoGateway()
      // Como a reconciliação do `initiate`: o pagamento que aponta para outra tentativa nunca é
      // cancelado por esta (`sameReference`).
      const read = await client.getPayment(paymentId)
      if (!sameReference(tx, read)) {
        payload.logger.warn({
          msg: 'Pix aberto: o pagamento do MP aponta para outra tentativa, não cancelado',
          transactionID: tx.id,
        })
        return none()
      }
      // O que ficar aberto vai ao log no `cancelPix` (o alerta, se ainda pagável).
      await cancelPix(
        await createLocalReq({ context: sourceContext('pix-aberto') }, payload),
        client,
        tx,
        read,
      )
      return none()
    }
    const seen = parsed.data.shipping
    if (
      shipping.service !== seen.service ||
      shipping.cents !== seen.seenCents ||
      // O prazo da tela cresceu (o frete recotado chega depois): o Pix promete o de antes.
      (seen.seenMaxDays !== undefined && seen.seenMaxDays > shipping.maxDays)
    ) {
      return await stale()
    }

    let items
    try {
      items = (await cartCharge(await createLocalReq({}, payload), cart)).items
    } catch (error) {
      // Carrinho comprado, item fora de venda ou sem estoque: não há o que reabrir, e o
      // QR antigo não fica pagável.
      if (error instanceof PaymentError && error.status < 500) return await stale()
      throw error
    }
    const fingerprint = checkoutFingerprint({
      // Logado, o plugin cobra no e-mail da conta (o do corpo não vale).
      email: user?.email ?? parsed.data.email,
      contact,
      delivery,
      shipping: {
        service: shipping.service,
        cents: shipping.cents,
        minDays: shipping.minDays,
        maxDays: shipping.maxDays,
      },
      items,
    })
    if (fingerprint !== tx.checkoutFingerprint) return await stale()

    // O estado e o QR de verdade estão no MP (pago, cancelado, vencido ou sem o código e a
    // imagem do QR não reabre: a tela segue para um pagamento novo).
    const payment = await mercadoPagoGateway().getPayment(paymentId)
    // O QR diz o valor da tentativa: o MP cobrando outro (ou sem dizer qual), o Pix pendente desta
    // tentativa não bate mais, e é cancelado como os outros (lote de Minors do fechamento).
    if (
      payment.status === 'pending' &&
      payment.external_reference === reference &&
      !amountMatches(tx, payment)
    ) {
      return await stale()
    }
    const qr = payment.point_of_interaction?.transaction_data
    const expiresAt = payment.date_of_expiration
    if (
      payment.status !== 'pending' ||
      payment.external_reference !== reference ||
      !qr?.qr_code ||
      !qr.qr_code_base64 ||
      !expiresAt ||
      !(Date.parse(expiresAt) > Date.now())
    ) {
      return none()
    }
    // O prazo deste Pix (o gravado na tentativa): o resumo mostra o que ele cobra, não o da
    // Entrega (decisão do dono, 07/12/2026); o "chega até" contado de hoje, como na cotação.
    const days = shippingDays({ minDays: shipping.minDays, maxDays: shipping.maxDays })
    return Response.json(
      {
        reference,
        pix: {
          qrCode: qr.qr_code,
          qrCodeBase64: qr.qr_code_base64,
          expiresAt,
          // O valor que este Pix cobra (o da tentativa): o nome do QR diz este, não o do resumo.
          ...(tx.amount ? { totalCents: tx.amount } : {}),
        },
        days,
      },
      { headers: noStore },
    )
  } catch (error) {
    // Banco, Access Token ausente ou MP fora: só o nome e o código do erro, nada do cliente
    // nem do MP.
    console.error('Pix aberto: falhou', safeErrorFields(error))
    return none(503)
  }
}
