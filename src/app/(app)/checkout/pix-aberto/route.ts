import configPromise from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { ownedCart } from '@/lib/checkout/ownedCart'
import { moneyOnHold } from '@/lib/checkout/purchase'
import { shippingHolds } from '@/lib/checkout/pendingValidity'
import { shippingDays } from '@/lib/checkout/shippingCharge'
import { fromForeignSite } from '@/lib/http/foreignSite'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'
import { limitRoute } from '@/lib/rateLimit/route'
import { keepPix, queueDiscardedPix } from '@/payments/jobs/otherPixTask'
import { cartCharge, OptionGoneError, PaymentError } from '@/payments/mercadopago/amount'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'
import { sourceContext } from '@/payments/mercadopago/history'
import { cancelPix } from '@/payments/mercadopago/initiate/previousAttempts'
import {
  amountMatches,
  PIX_EXPIRY_MARGIN_MS,
  sameReference,
  withoutMoneyIssue,
} from '@/payments/mercadopago/settle'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * Reabrir o Pix pendente (spec do checkout, Servidor 8): `POST /checkout/pix-aberto`
 * com `{ cartID, contact, delivery, shipping: { service, seenCents, seenMaxDays? } }`,
 * sem CPF. O servidor refaz a impressão do checkout (`checkoutFingerprint`) com os
 * itens e preços do banco e o frete gravado na tentativa; Pix pendente no MP,
 * dentro da validade (ou vencido há menos que a folga, `PIX_EXPIRY_MARGIN_MS`: a tela o dá por
 * vencido e confere o pago no último instante, P-1213), com a mesma impressão e o frete que a tela mostra
 * (`seenCents` igual ao gravado: o QR nunca cobra outro total que o do resumo; `seenMaxDays`, o
 * prazo máximo que a tela mostra, não maior que o gravado: o QR nunca promete um prazo menor que
 * o da tela; decisão do dono, 07/12/2026) →
 * `{ reference, pix, days }` (`pix.totalCents`: o valor desta tentativa, para o QR dizer o
 * que ele cobra; `days`: o prazo gravado nela, para o resumo mostrar o deste Pix); o Pix desta
 * tentativa pago ou em análise no MP (lido agora ou no cancelamento) → `{ reference, acompanhar:
 * true }`: a tela vai à Confirmação dele, onde o estado da compra concilia e diz o que houve
 * (P-1128; um pagamento novo seria recusado: o carrinho foi comprado ou espera a análise);
 * senão `{ reference: null }` (a tela segue para um pagamento novo, que confere o frete e
 * cancela este). O Pix criado sem código ainda (P-1106): com o mesmo checkout, acompanhar (é o
 * deste checkout); com o checkout mudado, `{ reference: null }` e o cancelamento só dele na fila
 * (a API não cancela a order nesse estado). Com dinheiro recebido sem pedido em outra tentativa do
 * carrinho (`moneyOnHold`): `{ reference: null }`, sem ler nem cancelar.
 * Só a conta dona do carrinho, logada (P-1152): carrinho de convidado (mesmo com o segredo), de
 * outra conta, ou sem login → 404. De outro site (`fromForeignSite`: a rota cancela só com o
 * cookie) → 403. A impressão não leva o e-mail (P-1171): a conta que trocou
 * de e-mail reabre o mesmo Pix; o corpo não o traz. Só POST, sempre sem cache.
 */

const SHIPPING_KEYS = SHIPPING_SERVICES.map((s) => s.key)
const requestSchema = z.object({
  cartID: z.number().int().min(1).max(MAX_DB_ID),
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
/** O Pix desta tentativa pago ou em análise: a tela acompanha na Confirmação (P-1128). */
const follow = (reference: string) =>
  Response.json({ reference, acompanhar: true }, { headers: noStore })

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
  const { cartID, contact, delivery } = parsed.data

  try {
    const payload = await getPayload({ config: configPromise })
    if (fromForeignSite(payload, request)) return none(403)
    const cart = await ownedCart(payload, request.headers, cartID)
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
          // A de "valor diferente" que o dono resolveu (o pedido preenchido) segue pendente, mas não
          // prende mais a cliente (`isResolvedMoney`).
          { or: [{ order: { exists: false } }, withoutMoneyIssue] },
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
    // Outra tentativa do carrinho com dinheiro recebido sem pedido: o QR não volta (pago, seria a 2ª
    // cobrança) nem é cancelado aqui. O pagamento novo responde "estamos conferindo".
    if (await moneyOnHold(payload, cart.id, tx.id)) return none()
    /**
     * O Pix que não bate mais com o checkout da tela (carrinho, preço, endereço, contato ou
     * frete mudaram): cancelado no MP agora, não só deixado de lado, porque o QR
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
      const result = await cancelPix(
        await createLocalReq({ context: sourceContext('pix-aberto') }, payload),
        client,
        tx,
        read,
      )
      // Pago no instante do cancelamento (virou pedido, ou aprovado sem pedido aqui), em análise ou
      // numa situação que a loja não conhece: nada a pagar de novo; a Confirmação diz o que houve.
      if (
        result === 'paid' ||
        result === 'unsettled' ||
        result === 'reviewing' ||
        result === 'unknown'
      ) {
        return follow(reference)
      }
      // Ainda sendo gerado (P-1106): a API não o cancela agora, e a Confirmação mostraria o
      // código deste checkout antigo (decisão A). A tela segue para um pagamento novo (que espera
      // com `pix_gerando` até o código chegar e então cancela este), e a fila o cancela mesmo que
      // a cliente desista: só ele (`only`), nunca o Pix novo do carrinho.
      // Uma vez por descarte, com uma só tarefa viva por Pix: a tarefa se repete sozinha enquanto
      // ele é gerado, e cada recarga do Pagamento pergunta de novo (sem isso, uma fila e um aviso
      // ao dono por recarga).
      if (result === 'generating') {
        try {
          await queueDiscardedPix(payload, cart.id, tx.id)
        } catch (error) {
          payload.logger.error({
            msg: 'Pix aberto: o Pix sendo gerado de um checkout que mudou não entrou na fila',
            transactionID: tx.id,
            ...safeErrorFields(error),
          })
        }
      }
      return none()
    }
    const seen = parsed.data.shipping
    // A regra da validade do pagamento pendente (P-1113): o frete gravado no Pix diante do que a
    // tela mostra agora. O prazo da tela cresceu (o frete recotado chega depois): o Pix promete o
    // de antes.
    if (
      !shippingHolds(
        { service: shipping.service, cents: shipping.cents, maxDays: shipping.maxDays },
        { service: seen.service, cents: seen.seenCents, maxDays: seen.seenMaxDays },
      )
    ) {
      return await stale()
    }

    let items
    try {
      items = (await cartCharge(await createLocalReq({}, payload), cart)).items
    } catch (error) {
      // A variação só perdeu uma opção no painel: o Pix já gerado não muda por isso (decisão do dono,
      // 24/12/2026). A conferência segue com os mesmos itens, e o que a cliente mudou ainda o cancela.
      if (error instanceof OptionGoneError) items = error.items
      // Carrinho comprado, item fora de venda ou sem estoque: não há o que reabrir, e o
      // QR antigo não fica pagável.
      else if (error instanceof PaymentError && error.status < 500) return await stale()
      else throw error
    }
    // Sem o e-mail (P-1171): o carrinho já é o da conta logada.
    const fingerprint = checkoutFingerprint({
      contact,
      delivery,
      // O serviço e o valor gravados são os da tela (`shippingHolds` acima).
      shipping: {
        service: seen.service,
        cents: seen.seenCents,
        minDays: shipping.minDays,
        maxDays: shipping.maxDays,
      },
      items,
    })
    if (fingerprint !== tx.checkoutFingerprint) return await stale()
    // O checkout é o deste Pix de novo (a cliente desfez a mudança): o cancelamento dele que ainda
    // estiver na fila não vale mais. A falha só vai ao log: na pior hipótese, a fila o cancela, e a
    // tela gera outro. Resta uma corrida entre pedidos: o da mudança ainda no meio (lendo e
    // tentando cancelar no MP, ~1 s) quando o da volta chega; a marca dele entra depois desta
    // limpeza e a fila cancela o Pix (o defeito de antes, só nessa janela; sem perda de dinheiro).
    try {
      await keepPix(payload, tx.id)
    } catch (error) {
      payload.logger.error({
        msg: 'Pix aberto: a marca de descartado não saiu',
        transactionID: tx.id,
        ...safeErrorFields(error),
      })
    }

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
    // Pago (o aviso ainda não chegou) ou em análise: a Confirmação concilia e diz o que houve.
    if (
      payment.external_reference === reference &&
      (payment.status === 'approved' || payment.status === 'in_process')
    ) {
      return follow(reference)
    }
    const qr = payment.point_of_interaction?.transaction_data
    // Um relógio só para a validade e a marca `vencido`.
    const now = Date.now()
    const expiresAt = payment.date_of_expiration
    if (
      payment.status !== 'pending' ||
      payment.external_reference !== reference ||
      !qr?.qr_code ||
      !qr.qr_code_base64 ||
      !expiresAt ||
      // Vencido há pouco, ainda na folga (P-1213): pode ter sido pago no último instante. A tela,
      // vendo-o vencido, não mostra o código e segue conferindo pela folga (item 2.1).
      !(Date.parse(expiresAt) + PIX_EXPIRY_MARGIN_MS > now)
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
          // Vencido pelo relógio do servidor (na folga, P-1213): a tela não mostra o código, mesmo
          // com o relógio do aparelho atrasado.
          ...(Date.parse(expiresAt) <= now ? { vencido: true } : {}),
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
