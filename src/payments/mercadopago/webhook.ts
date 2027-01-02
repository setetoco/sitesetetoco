import { InvalidWebhookSignatureError, WebhookSignatureValidator } from 'mercadopago'
import type { Endpoint, Payload, PayloadRequest } from 'payload'

import { firstInWindow, forgetMark } from '@/lib/rateLimit'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { kickPaymentQueue } from '@/payments/jobs/kick'
import { CHARGEBACK_NOTICE_TASK, FRAUD_ALERT_TASK, PAYMENT_QUEUE } from '@/payments/jobs/names'
import { queueOwnerAlert } from '@/payments/jobs/ownerAlert'
import { markPaymentWork, queuedPaymentWork } from '@/payments/jobs/queued'

import type { MercadoPagoGateway } from './client'
import { setPaymentSource } from './history'
import { noticeOf } from './notice'
import { applyOrderNotice } from './orderNotice'
import { inTransaction } from './settle'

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
  const found = signatureParts(xSignature, 'ts')
  const ts = found.length === 1 ? found[0] : undefined
  if (!ts || !/^\d+$/.test(ts)) return false
  const ms = ts.length >= 13 ? Number(ts) : Number(ts) * 1000
  return Math.abs(Date.now() - ms) <= TOLERANCE_SECONDS * 1000
}

/** Os valores não vazios da parte `key` do x-signature, lidos como o SDK os lê. */
function signatureParts(xSignature: string, key: string): string[] {
  return xSignature.split(',').flatMap((part) => {
    const eq = part.indexOf('=')
    if (eq === -1 || part.slice(0, eq).trim().toLowerCase() !== key) return []
    const value = part.slice(eq + 1).trim()
    return value ? [value] : []
  })
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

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
 * A 1ª chegada desta assinatura (T1 da lista dos avisos): a mesma entrega assinada, repetida
 * dentro da janela de 5 min, passa uma vez só. O `v1` fica na tabela dos limites por 2 janelas
 * (`webhookSeen`): o `ts` aceito vai de 5 min antes a 5 min depois de agora. O reenvio do Mercado
 * Pago, 15 min depois, tem de vir com outra assinatura: a do 1º envio já estaria vencida.
 */
async function firstDelivery(req: PayloadRequest, v1: string): Promise<boolean> {
  return inTransaction(req, () => firstInWindow(req, 'webhookSeen', v1))
}

/** Apaga a marca da entrega que falhou: a falha só vai ao log (o pior é barrar um reenvio). */
async function forgetDelivery(req: PayloadRequest, v1: string): Promise<void> {
  try {
    await forgetMark(req.payload, 'webhookSeen', v1)
  } catch (error) {
    req.payload.logger.warn({
      msg: 'Webhook do Mercado Pago: falha ao apagar a marca da entrega que falhou',
      ...safeErrorFields(error),
    })
  }
}

/**
 * Põe o aviso na fila, numa transação, antes de responder (o Mercado Pago espera até 22 s e, no
 * alerta de fraude, não reenvia). `once`: a chave que faz o mesmo aviso entrar uma vez só
 * (`paymentAlert`), gravada junto. Devolve `false` se já tinha entrado.
 */
async function queueNotice(
  req: PayloadRequest,
  once: string | undefined,
  queue: () => Promise<void>,
): Promise<boolean> {
  return inTransaction(req, async () => {
    if (once && !(await firstInWindow(req, 'paymentAlert', once))) return false
    await queue()
    markPaymentWork(req)
    return true
  })
}

/**
 * `POST /api/payments/mercadopago/webhooks`: os avisos do Mercado Pago. Confere a assinatura
 * (HMAC do x-signature com a chave secreta) e a janela de tempo, e recusa a mesma entrega repetida.
 * - "Order": lê a order na API (nunca o status do corpo) e liquida, na hora.
 * - "Contestações", "Alertas de fraude" e "Reclamações": grava na fila e responde; a leitura no
 *   Mercado Pago, se houver, fica para a fila (`noticeOf` diz o que cada um traz).
 * Responde 200 para tudo que não deve ser reenviado; 500 só quando vale o MP tentar de novo; 400
 * ao aviso assinado sem o número que ele devia trazer (nunca um 200 calado, P-1124).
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
    const xSignature = req.headers.get('x-signature') ?? ''
    try {
      WebhookSignatureValidator.validate({
        xSignature,
        xRequestId: req.headers.get('x-request-id') ?? '',
        // O MP assina com o id em minúsculas, embora o da order chegue em maiúsculas
        // (`ORD…`) na query e no corpo: com o id como veio, a assinatura dele não confere
        // (medido com notificações reais, 05/12/2026).
        dataId: (url.searchParams.get('data.id') ?? '').toLowerCase(),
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
    // Um `v1` só, como o `ts`: a trava da entrega repetida usa o mesmo que o SDK conferiu.
    const v1s = signatureParts(xSignature, 'v1')
    const v1 = v1s.length === 1 ? v1s[0] : undefined
    if (!v1) {
      logBadSignature(payload)
      return json({ message: 'Assinatura inválida.' }, 401)
    }
    try {
      if (!(await firstDelivery(req, v1))) {
        return json({ received: true, result: 'repeated' })
      }
    } catch (error) {
      payload.logger.error({
        msg: 'Webhook do Mercado Pago: falha ao conferir a entrega repetida',
        ...safeErrorFields(error),
      })
      return json({ message: 'Tente de novo.' }, 500)
    }

    // A entrega que falhou, também por uma exceção, não conta como vista: o reenvio com a mesma
    // assinatura, dentro da janela, passa e é tratado de novo.
    let response: Response | undefined
    try {
      response = await answerNotice(req, gateway, url)
      return response
    } finally {
      if (!response || response.status >= 500) await forgetDelivery(req, v1)
    }
  },
})

/**
 * O aviso assinado e novo, pelo que ele pede (`noticeOf`): a resposta que o Mercado Pago recebe.
 */
async function answerNotice(
  req: PayloadRequest,
  gateway: () => MercadoPagoGateway,
  url: URL,
): Promise<Response> {
  const { payload } = req
  const body: unknown = req.data ?? (await req.json?.().catch(() => undefined))
  const notice = noticeOf(url.searchParams, body)
  switch (notice.kind) {
    case 'order':
      return orderNotice(req, gateway, notice.order)
    case 'order-without-id':
      payload.logger.error({ msg: 'Webhook do Mercado Pago: aviso de order sem o id' })
      return json({ message: 'Aviso sem o id da order.' }, 400)
    case 'chargeback':
      return queued(req, { msg: CHARGEBACK_NOT_QUEUED, order: notice.order }, undefined, () =>
        req.payload.jobs
          .queue({
            task: CHARGEBACK_NOTICE_TASK,
            queue: PAYMENT_QUEUE,
            input: { order: notice.order },
            req,
          })
          .then(() => undefined),
      )
    case 'chargeback-without-order':
      payload.logger.error({ msg: 'Webhook do Mercado Pago: contestação sem o id da order' })
      return json({ message: 'Aviso sem o id da order.' }, 400)
    case 'fraud': {
      const { notification, payment } = notice
      return queued(
        req,
        { msg: FRAUD_NOT_QUEUED, notification, payment },
        // Um por alerta distinto: o id assinado e o pagamento juntos, para um corpo forjado com
        // a assinatura de um alerta verdadeiro não calar o verdadeiro (F7).
        `alerta-de-fraude:${notification}:${payment ?? ''}`,
        () =>
          req.payload.jobs
            .queue({
              task: FRAUD_ALERT_TASK,
              queue: PAYMENT_QUEUE,
              input: { notification, ...(payment ? { payment } : {}) },
              req,
            })
            .then(() => undefined),
      )
    }
    case 'fraud-without-id':
      payload.logger.error({ msg: 'Webhook do Mercado Pago: alerta de fraude sem o id' })
      return json({ message: 'Aviso sem o id do alerta.' }, 400)
    case 'claim':
      return queued(
        req,
        { msg: CLAIM_NOT_QUEUED, claim: notice.claim },
        `reclamacao:${notice.claim}`,
        () => queueOwnerAlert(req, { kind: 'reclamacao', claim: notice.claim }),
      )
    case 'claim-without-id':
      payload.logger.error({ msg: 'Webhook do Mercado Pago: reclamação sem o número' })
      return json({ message: 'Aviso sem o número da reclamação.' }, 400)
    case 'other':
      // O `payment` antigo e os eventos que a loja não usa: nada a fazer. O aviso mostra, no
      // log, um painel do Mercado Pago com o evento errado marcado.
      payload.logger.warn({ msg: 'Webhook do Mercado Pago: evento ignorado', type: notice.type })
      return json({ received: true, result: 'ignored' })
    default: {
      // Aviso novo em `Notice` sem caminho aqui reprova o `tsc`.
      const unknown: never = notice
      void unknown
      return json({ received: true, result: 'ignored' })
    }
  }
}

const CHARGEBACK_NOT_QUEUED = 'ALERTA: aviso de contestação do Mercado Pago não gravado na fila'
const FRAUD_NOT_QUEUED = 'ALERTA: alerta de fraude do Mercado Pago não gravado na fila'
const CLAIM_NOT_QUEUED = 'ALERTA: aviso de reclamação do Mercado Pago não gravado na fila'

/**
 * Grava o aviso na fila e responde. Falhou a gravação: o erro no log, só com os números de formato
 * conferido, e 500, para a entrega ficar como falha no monitor do painel do Mercado Pago.
 */
async function queued(
  req: PayloadRequest,
  failure: { msg: string; [key: string]: unknown },
  once: string | undefined,
  queue: () => Promise<void>,
): Promise<Response> {
  let first: boolean
  try {
    first = await queueNotice(req, once, queue)
  } catch (error) {
    req.payload.logger.error({ ...failure, ...safeErrorFields(error) })
    return json({ message: 'Tente de novo.' }, 500)
  }
  if (first) kickPaymentQueue(req.payload)
  return json({ received: true, result: first ? 'queued' : 'already-queued' })
}

/** O aviso de order: lê a order e liquida, na hora (`applyOrderNotice`). */
async function orderNotice(
  req: PayloadRequest,
  gateway: () => MercadoPagoGateway,
  id: string,
): Promise<Response> {
  const { payload } = req
  setPaymentSource(req, 'webhook')
  let client: MercadoPagoGateway
  try {
    client = gateway()
  } catch (error) {
    // Sem o cliente (o token faltando): a leitura não sai, e vale o MP reenviar.
    payload.logger.error({
      msg: 'Falha ao consultar a order no Mercado Pago',
      paymentId: id,
      ...safeErrorFields(error),
    })
    return json({ message: 'Tente de novo.' }, 500)
  }
  const read = await applyOrderNotice(req, client, id)
  switch (read.status) {
    case 'not-found':
      payload.logger.warn({ msg: 'Webhook do Mercado Pago para order inexistente', paymentId: id })
      return json({ received: true, result: 'ignored' })
    case 'read-failed':
      payload.logger.error({
        msg: 'Falha ao consultar a order no Mercado Pago',
        paymentId: id,
        ...safeErrorFields(read.error),
      })
      return json({ message: 'Tente de novo.' }, 500)
    case 'settle-failed':
      // 500: o MP reenvia o aviso.
      payload.logger.error({
        msg: 'Webhook do Mercado Pago: falha ao liquidar o pagamento',
        paymentId: id,
        ...safeErrorFields(read.error),
      })
      return json({ message: 'Tente de novo.' }, 500)
    case 'settled':
      // Pedido novo (os outros Pix do carrinho) ou aviso ao dono na fila: adianta depois da resposta.
      if (queuedPaymentWork(req)) kickPaymentQueue(payload)
      return json({ received: true, result: read.result })
    default: {
      const unknown: never = read
      void unknown
      return json({ message: 'Tente de novo.' }, 500)
    }
  }
}
