import { InvalidWebhookSignatureError, WebhookSignatureValidator } from 'mercadopago'
import type { Endpoint, Payload } from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { queuedPaymentWork } from '@/payments/jobs/queued'

import type { MercadoPagoGateway, PaymentResponse } from './client'
import { setPaymentSource } from './history'
import { confirmHeldRefund } from './initiate/previousAttempts'
import { settlePayment } from './settle'

/** Janela aceita entre o `ts` da assinatura e agora (anti-replay). */
const TOLERANCE_SECONDS = 300

/**
 * `ts` do x-signature em segundos ou milissegundos: as notificações reais trazem 10
 * dígitos (segundos; medido em 05/12/2026), e a documentação do MP já mostrou 13 (ms).
 * Aceita os dois; fora da janela, recusa.
 * Mais de um `ts` também recusa: o SDK valida o HMAC pelo último e aqui se leria
 * o primeiro, então uma notificação velha passaria com um `ts` novo na frente.
 * O cabeçalho é lido exatamente como o SDK (`parseSignatureHeader`): partes por
 * vírgula, chave sem espaços e em minúsculas, valor sem espaços.
 */
function fresh(xSignature: string): boolean {
  const found = xSignature
    .split(',')
    .map((part) => {
      const eq = part.indexOf('=')
      return eq === -1
        ? undefined
        : { key: part.slice(0, eq).trim().toLowerCase(), value: part.slice(eq + 1).trim() }
    })
    .filter((p) => p?.key === 'ts' && p.value)
  const ts = found.length === 1 ? found[0]!.value : undefined
  if (!ts || !/^\d+$/.test(ts)) return false
  const ms = ts.length >= 13 ? Number(ts) : Number(ts) * 1000
  return Math.abs(Date.now() - ms) <= TOLERANCE_SECONDS * 1000
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

/**
 * Os tipos de aviso que o Mercado Pago documenta (Webhooks e notificações opcionais). A loja só
 * trata o `order`; os outros vão ao log pelo nome, e o que não está aqui, como "desconhecido".
 */
const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'order',
  'payment',
  'merchant_order',
  'topic_merchant_order_wh',
  'topic_chargebacks_wh',
  'topic_claims_integration_wh',
  'stop_delivery_op_wh',
  'mp-connect',
  'point_integration_wh',
  'plan',
  'subscription',
  'invoice',
])

/** De quanto em quanto tempo, no máximo, o log registra avisos com assinatura errada. */
export const BAD_SIGNATURE_LOG_MS = 10 * 60_000
const badSignatures = { loggedAt: -Infinity, count: 0 }

/**
 * Aviso com assinatura errada ou vencida (P-1136): 1 linha de log por intervalo e por servidor,
 * com quantos chegaram desde a última. Uma enxurrada de avisos falsos não enche o log, e um
 * segredo trocado (todos os avisos de verdade recusados) ainda aparece.
 */
function logBadSignature(payload: Payload): void {
  badSignatures.count += 1
  const now = Date.now()
  if (now - badSignatures.loggedAt < BAD_SIGNATURE_LOG_MS) return
  payload.logger.warn({
    msg: 'Webhook do Mercado Pago: avisos com assinatura inválida ou vencida recusados',
    count: badSignatures.count,
  })
  badSignatures.loggedAt = now
  badSignatures.count = 0
}

/** Para os testes: começa a contagem do zero. */
export function resetBadSignatureLog(): void {
  badSignatures.loggedAt = -Infinity
  badSignatures.count = 0
}

/**
 * `POST /api/payments/mercadopago/webhooks`: recebe a notificação do evento "Order
 * (Mercado Pago)" (`type=order`, `data.id` = id da order). Valida a assinatura (HMAC do
 * x-signature com a chave secreta), lê a order na API do MP (nunca o status que vem no
 * corpo) e liquida. Responde 200 para tudo que não deve ser reenviado; 500 só quando
 * vale o MP tentar de novo. Outros eventos (o `payment` antigo, contestações) são
 * ignorados com 200.
 */
export const webhookEndpoint = (gateway: () => MercadoPagoGateway): Endpoint => ({
  path: '/webhooks',
  method: 'post',
  handler: async (req) => {
    const { payload } = req
    const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim()
    if (!secret) {
      payload.logger.error({ msg: 'Webhook do Mercado Pago sem chave secreta configurada' })
      return json({ message: 'Indisponível.' }, 503)
    }

    const url = new URL(req.url ?? 'http://localhost')
    const dataId = url.searchParams.get('data.id') ?? ''
    const xSignature = req.headers.get('x-signature') ?? ''
    try {
      WebhookSignatureValidator.validate({
        xSignature,
        xRequestId: req.headers.get('x-request-id') ?? '',
        // O MP assina com o id em minúsculas, embora o da order chegue em maiúsculas
        // (`ORD…`) na query e no corpo: com o id como veio, a assinatura dele não confere
        // (medido com notificações reais, 05/12/2026).
        dataId: dataId.toLowerCase(),
        secret,
      })
    } catch (error) {
      if (error instanceof InvalidWebhookSignatureError) {
        logBadSignature(payload)
        return json({ message: 'Assinatura inválida.' }, 401)
      }
      throw error
    }
    if (!fresh(xSignature)) {
      logBadSignature(payload)
      return json({ message: 'Assinatura vencida.' }, 401)
    }

    const body = (req.data ?? (await req.json?.().catch(() => undefined))) as
      { type?: string } | undefined
    const type = url.searchParams.get('type') ?? body?.type
    if (type === 'order' && !dataId) {
      // Aviso de order assinado e sem o id: nada a ler, mas nunca um 200 calado (P-1124). O
      // 400 deixa o aviso como falho no painel do MP, e o erro fica no log.
      payload.logger.error({ msg: 'Webhook do Mercado Pago: aviso de order sem o id' })
      return json({ message: 'Aviso sem o id da order.' }, 400)
    }
    if (type !== 'order') {
      // Outro evento (o `payment` antigo, contestações): nada a fazer. O aviso mostra, no
      // log, um painel do Mercado Pago com o evento errado marcado.
      payload.logger.warn({
        msg: 'Webhook do Mercado Pago: evento ignorado',
        // O tipo vem do endereço ou do corpo, fora da assinatura: no log, só um da lista.
        type: type && KNOWN_TYPES.has(type) ? type : 'desconhecido',
      })
      return json({ received: true, result: 'ignored' })
    }

    let payment: PaymentResponse
    try {
      payment = await gateway().getPayment(dataId)
    } catch (error) {
      // Order que não existe (a "Simular notificação" do painel manda um id fictício; a
      // Orders responde 404 a um id numérico, a um texto qualquer e a um id bem formado
      // que não existe, medido em 05/12/2026): não há o que reenviar; 500 faria o MP
      // repetir a notificação por dias.
      if ((error as { status?: unknown })?.status === 404) {
        payload.logger.warn({
          msg: 'Webhook do Mercado Pago para order inexistente',
          paymentId: dataId,
        })
        return json({ received: true, result: 'ignored' })
      }
      payload.logger.error({
        msg: 'Falha ao consultar a order no Mercado Pago',
        paymentId: dataId,
        ...safeErrorFields(error),
      })
      return json({ message: 'Tente de novo.' }, 500)
    }
    setPaymentSource(req, 'webhook')
    let result
    try {
      result = await settlePayment(req, payment)
      await confirmHeldRefund(req, gateway(), payment)
    } catch (error) {
      // Falha do banco na liquidação: a mensagem dela repete os parâmetros da consulta (CPF,
      // e-mail, endereço da tentativa) e não vai ao log (P-1120). 500: o MP reenvia o aviso.
      payload.logger.error({
        msg: 'Webhook do Mercado Pago: falha ao liquidar o pagamento',
        paymentId: dataId,
        ...safeErrorFields(error),
      })
      return json({ message: 'Tente de novo.' }, 500)
    }
    // Pedido novo (os outros Pix do carrinho) ou aviso ao dono na fila: adianta depois da resposta.
    if (queuedPaymentWork(req)) kickPaymentQueue(payload)
    return json({ received: true, result })
  },
})
