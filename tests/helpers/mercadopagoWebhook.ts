import { createHmac } from 'node:crypto'
import { createLocalReq, type Payload, type PayloadRequest } from 'payload'
import { STORE_URL } from './storeUrl'

export type NotifyOptions = {
  secret: string
  ts?: number
  type?: string
  signature?: string | null
  /** O id que entra na assinatura (por padrão, o da order em minúsculas, como o MP faz). */
  signedId?: string
  /** O que o corpo traz em `data` além do id (o MP manda o status da order; a loja não o lê). */
  data?: Record<string, unknown>
}

/**
 * Notificação de uma order como o Mercado Pago manda (medido com uma notificação real em
 * 05/12/2026): query `data.id`/`type=order`, headers `x-request-id` e `x-signature`, e a
 * assinatura pela fórmula do MP, HMAC-SHA256 de `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`,
 * com o id **em minúsculas**, embora ele chegue em maiúsculas (`ORD…`) na query e no corpo.
 */
export async function webhookRequest(
  payload: Payload,
  orderId: string,
  opts: NotifyOptions,
): Promise<PayloadRequest> {
  // O MP manda o `ts` em segundos (10 dígitos, medido); o teste pode passar outro.
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000))
  const requestId = `req-${Math.random()}`
  // Sem id, a parte `id:` sai do texto assinado (a regra do MP, que o SDK segue).
  const signedId = opts.signedId ?? orderId.toLowerCase()
  const v1 = createHmac('sha256', opts.secret)
    .update(`${signedId ? `id:${signedId};` : ''}request-id:${requestId};ts:${ts};`)
    .digest('hex')
  const type = opts.type ?? 'order'
  const headers = new Headers({ 'x-request-id': requestId, 'content-type': 'application/json' })
  if (opts.signature !== null) headers.set('x-signature', opts.signature ?? `ts=${ts},v1=${v1}`)
  const req = await createLocalReq({}, payload)
  return Object.assign(req, {
    headers,
    url: `${STORE_URL}/api/payments/mercadopago/webhooks?data.id=${orderId}&type=${type}`,
    data: { type, action: 'order.processed', data: { id: orderId, ...opts.data } },
  })
}
