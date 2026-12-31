import { after } from 'next/server'
import { createLocalReq, type Payload } from 'payload'
import { z } from 'zod'

import { MAX_DB_ID } from '@/lib/cart/rules'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { OPEN_PIX_CEILING_MS } from '@/lib/checkout/deadline'
import { checkoutFingerprint } from '@/lib/checkout/fingerprint'
import { cartOfUser } from '@/lib/checkout/ownedCart'
import { CHALLENGE_MINUTES } from '@/lib/checkout/challenge'
import { moneyOnHold, purchaseReference } from '@/lib/checkout/purchase'
import { shippingHolds } from '@/lib/checkout/pendingValidity'
import { idOf } from '@/lib/product/stock'
import { shippingDays } from '@/lib/checkout/shippingCharge'
import { MAX_JSON_BODY_BYTES, readBody } from '@/lib/http/readBody'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'
import { signedInGate } from '@/lib/rateLimit/route'
import { keepPix, queueDiscardedPix } from '@/payments/jobs/otherPixTask'
import { cartCharge, OptionGoneError, PaymentError } from '@/payments/mercadopago/amount'
import { mercadoPagoGateway } from '@/payments/mercadopago/client'
import { sourceContext } from '@/payments/mercadopago/history'
import {
  attemptsOf,
  cancelPix,
  CHALLENGE_PENDING,
  isCard,
  releasedCard,
} from '@/payments/mercadopago/initiate/previousAttempts'
import { amountMatches, PIX_EXPIRY_MARGIN_MS, sameReference } from '@/payments/mercadopago/settle'
import type { Cart } from '@/payload-types'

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
 * Também o cartão desta compra (a volta depois do F5, ou da aba que o navegador recarregou na ida
 * ao app do banco), só pelo banco, sem ler nem cancelar no MP (`cardAnswer`): o carrinho já
 * comprado → acompanhar a tentativa que o comprou (o Pix que sobrou, a fila dos outros Pix
 * cancela); sem Pix que reabra (nenhum pendente, ou o pendente no banco vencido, fechado no MP
 * ou de outra referência), o cartão em curso, em análise ou sem resposta → acompanhar;
 * o desafio do banco ainda aberto → `{ reference, cartao: 'desafio', ate }` (`ate`: o fim da espera
 * dele, como a tela conta); o cartão liberado depois de 48 h em análise (D-0107) →
 * `{ reference: null, cartaoLiberado: true }` (a tela segue para um pagamento novo, com o aviso).
 * Só a conta dona do carrinho, logada (P-1152): carrinho de convidado (mesmo com o segredo) ou de
 * outra conta → 404; sem login → 401. De outro site (`fromForeignSite`: a rota cancela só com o
 * cookie) → 403. A impressão não leva o e-mail (P-1171): a conta que trocou
 * de e-mail reabre o mesmo Pix; o corpo não o traz. Só POST, sempre sem cache. Falha ou passou do
 * teto de tempo (`OPEN_PIX_CEILING_MS`): 503 `{ reference: null }`, que a tela lê como "não sei".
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

/** O desafio do 3DS que a tela ainda espera: os 40 min dele, com a folga de 1 min da tela. */
const CHALLENGE_WAIT_MS = (CHALLENGE_MINUTES + 1) * 60_000

/**
 * O cartão desta compra, quando não há Pix que reabra (o pagamento de cartão cancela os Pix antes
 * de cobrar, e o Pix gerado cancela o desafio: os dois não convivem; o vencido que a loja não
 * cancelou fica pendente no banco, e não esconde o cartão, P-2495). Só lê o banco. A
 * tentativa em curso mais nova decide (a liberada, D-0107, não barra mais nada e fica para o fim):
 * - sendo aprovada (`processing`) ou cartão pendente, com ou sem resposta: acompanhar, salvo o
 *   desafio do 3DS à espera da cliente;
 * - o desafio dentro da espera da tela: o desafio, com o fim dela; vencido, nada: o pagamento novo
 *   lê e cancela o desafio antes de cobrar (`settlePreviousAttempts`);
 * - só a liberada: o aviso dela.
 * Nenhum: `null` (a resposta de sempre, `{ reference: null }`).
 */
async function cardAnswer(
  payload: Payload,
  cart: Cart,
  accountID: number,
): Promise<Response | null> {
  // Só as desta conta: a referência de outra nunca sai daqui (como no `purchaseReference`).
  const attempts = (
    await attemptsOf(await createLocalReq({}, payload), cart.id, ['pending', 'processing'])
  ).filter((tx) => idOf(tx.customer) === accountID)
  const newest = attempts
    .filter((tx) => tx.status === 'processing' || (isCard(tx) && !releasedCard(tx)))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)[0]
  const reference = newest?.mercadopago?.reference
  if (newest && reference) {
    const challenge =
      newest.status === 'pending' &&
      !!newest.mercadopago?.paymentId &&
      newest.mercadopago.statusDetail === CHALLENGE_PENDING
    if (!challenge) return follow(reference)
    const until = Date.parse(newest.createdAt) + CHALLENGE_WAIT_MS
    if (!(until > Date.now())) return null
    return Response.json(
      { reference, cartao: 'desafio', ate: new Date(until).toISOString() },
      { headers: noStore },
    )
  }
  if (attempts.some(releasedCard)) {
    return Response.json({ reference: null, cartaoLiberado: true }, { headers: noStore })
  }
  return null
}

/** O corpo conferido; `null` quando torto ou acima do teto. */
async function readRequest(request: Request) {
  try {
    // O maior pedido válido (endereço e contato no limite) cabe com folga no teto.
    const text = await readBody(request, MAX_JSON_BODY_BYTES)
    if (text === null) return null
    const parsed = requestSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * A resposta da rota, ou `null` passado o teto (`OPEN_PIX_CEILING_MS`). `reopen` nunca rejeita: a
 * falha já vira 503 lá dentro, também a que chega depois do teto.
 */
async function withinCeiling(work: Promise<Response>): Promise<Response | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), OPEN_PIX_CEILING_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * O trabalho que segue depois do teto pode abrir transação (o Pix pago no instante do
 * cancelamento vira pedido): o `after` do Next mantém o processo vivo até ele acabar, na
 * hospedagem que congela depois da resposta (P-1162). Fora de um pedido do Next (testes), segue
 * sozinho.
 */
function keepAlive(work: Promise<Response>): void {
  try {
    after(() => work.then(() => undefined))
  } catch {
    if (process.env.NODE_ENV === 'production') {
      console.error('Pix aberto: sem o `after` do Next; o trabalho depois do teto pode parar')
    }
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    // Os limites contam depois do login e da origem (P-2078): o pedido de fora não gasta a vez
    // da cliente.
    const gate = await signedInGate(
      request,
      { ip: 'pixOpen', account: 'pixOpenAccount', foreignSite: true },
      none,
    )
    if (!gate.ok) return gate.response
    const { payload, user } = gate
    // O Pix de um checkout que mudou, quando o teto passa no meio do cancelamento: vai à fila.
    let discardOnLate: (() => Promise<void>) | undefined
    // Passou do teto: o que segue por trás não cancela mais direto, só pela fila posta na hora do
    // teto, cuja marca a volta ao mesmo checkout apaga (`keepPix`). Sem isso, a tela que já mostrou
    // o QR de novo ficaria com um código cancelado por trás. O cancelamento já em curso no MP
    // nessa hora não se desfaz (até 10 s). O teto antes de começar o descarte: o próximo "Gerar"
    // cancela o Pix antigo antes de criar outro.
    let late = false
    const reopen = async (): Promise<Response> => {
      try {
        return await reopenPix()
      } catch (error) {
        // Banco, Access Token ausente ou MP fora: só o nome e o código do erro, nada do cliente
        // nem do MP.
        console.error('Pix aberto: falhou', safeErrorFields(error))
        return none(503)
      }
    }
    const reopenPix = async (): Promise<Response> => {
      const data = await readRequest(request)
      if (!data) return none(400)
      const { cartID, contact, delivery } = data
      const cart = await cartOfUser(payload, user.id, cartID)
      if (!cart) return none(404)
      // Comprado (o cartão aprovado no app do banco, ou outra aba): a Confirmação da compra, nunca
      // o carrinho vazio, sem depender do Mercado Pago. O Pix que sobrou, a fila enfileirada na
      // transação da compra o cancela (`queueOtherPix`, P-1127). A compra de outra conta fica de
      // fora (`purchaseReference`).
      if (cart.purchasedAt) {
        const bought = await purchaseReference(payload, cart.id, user.id)
        return bought ? follow(bought) : none()
      }

      // A tentativa mais nova com QR mostrado; as anteriores o pagamento novo cancela.
      const { docs } = await payload.find({
        collection: 'transactions',
        depth: 0,
        limit: 1,
        pagination: false,
        sort: '-createdAt',
        // A dona do carrinho já conferida (`cartOfUser`), e a consulta é só dele.
        overrideAccess: true,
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
      // Sem Pix que reabra: o cartão desta compra, ou nada. O Pix pendente no banco que não reabre
      // (vencido que a loja não cancelou, fechado no MP, de outra referência, ou de um checkout
      // mudado que o MP não deixou cancelar) não esconde o cartão pago depois dele (P-2495).
      const withoutPix = async () => (await cardAnswer(payload, cart, user.id)) ?? none()
      if (!tx) return await withoutPix()
      const shipping = tx.shipping
      const { reference, paymentId } = tx.mercadopago ?? {}
      if (
        !tx.checkoutFingerprint ||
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
       * cancelamento que falha, ou a leitura antes dele, vai ao log (o alerta, se o Pix segue
       * pagável) e à fila, que tenta de novo mesmo que a cliente feche a aba.
       */
      /**
       * O Pix de um checkout que mudou e que a loja não cancelou agora vai à fila: só ele (`only`),
       * nunca o Pix novo do carrinho. Uma vez por descarte, com uma só tarefa viva por Pix: a tarefa
       * se repete sozinha, e cada recarga do Pagamento pergunta de novo (sem isso, uma fila e um
       * aviso ao dono por recarga). A falha ao enfileirar vai ao log.
       */
      const queueDiscard = async () => {
        try {
          await queueDiscardedPix(payload, cart.id, tx.id)
        } catch (error) {
          payload.logger.error({
            msg: 'Pix aberto: o Pix de um checkout que mudou não entrou na fila',
            transactionID: tx.id,
            ...safeErrorFields(error),
          })
        }
      }
      // Depois do teto, só a fila da hora do teto vale: uma marca nova aqui passaria por cima da
      // volta ao mesmo checkout (`keepPix`), e a fila cancelaria o QR que a tela mostra de novo.
      const discardLater = async () => {
        if (!late) await queueDiscard()
      }
      const stale = async () => {
        discardOnLate = queueDiscard
        const client = mercadoPagoGateway()
        // Como a reconciliação do `initiate`: o pagamento que aponta para outra tentativa nunca é
        // cancelado por esta (`sameReference`). A leitura que falha: 503, e a fila lê antes de
        // cancelar.
        let read
        try {
          read = await client.getPayment(paymentId)
        } catch (error) {
          await discardLater()
          throw error
        }
        if (!sameReference(tx, read)) {
          payload.logger.warn({
            msg: 'Pix aberto: o pagamento do MP aponta para outra tentativa, não cancelado',
            transactionID: tx.id,
          })
          return await withoutPix()
        }
        // Passou do teto: o Pix já foi à fila na hora dele.
        if (late) return none()
        // O que ficar aberto vai ao log no `cancelPix` (o alerta, se ainda pagável). O banco que
        // falha ao aplicar a resposta (o erro sobe): não se sabe se o Pix fechou, e a fila confere.
        let result
        try {
          result = await cancelPix(
            await createLocalReq({ context: sourceContext('pix-aberto') }, payload),
            client,
            tx,
            read,
          )
        } catch (error) {
          await discardLater()
          throw error
        }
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
        // a cliente desista (`discardLater`). O cancelamento que falhou (`open`): o mesmo caminho, e
        // a fila relê antes de cancelar.
        if (result === 'generating' || result === 'open') await discardLater()
        return await withoutPix()
      }
      const seen = data.shipping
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
        return await withoutPix()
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
    }
    const work = reopen()
    const answer = await withinCeiling(work)
    if (answer) return answer
    // Passou do teto: "não sei" (503), e a tela oferece "Tentar de novo" sem gerar outro Pix. A
    // leitura segue por trás e responde a ninguém; o cancelamento que estava no meio vai à fila.
    late = true
    keepAlive(work)
    payload.logger.warn({ msg: 'Pix aberto: passou do teto de tempo; respondeu "não sei"' })
    await discardOnLate?.()
    return none(503)
  } catch (error) {
    // Banco, Access Token ausente ou MP fora: só o nome e o código do erro, nada do cliente
    // nem do MP.
    console.error('Pix aberto: falhou', safeErrorFields(error))
    return none(503)
  }
}
