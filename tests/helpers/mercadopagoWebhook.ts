import { createHmac } from 'node:crypto'
import { createLocalReq, type Payload, type PayloadRequest } from 'payload'

export type NotifyOptions = {
  secret: string
  ts?: number
  type?: string
  signature?: string | null
}

/**
 * Notificação de pagamento como o Mercado Pago manda (query `data.id`/`type`,
 * headers `x-request-id` e `x-signature`), assinada com o segredo pela fórmula do
 * MP: HMAC-SHA256 de `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`.
 */
export async function webhookRequest(
  payload: Payload,
  paymentId: string,
  opts: NotifyOptions,
): Promise<PayloadRequest> {
  const ts = String(opts.ts ?? Date.now())
  const requestId = `req-${Math.random()}`
  const v1 = createHmac('sha256', opts.secret)
    .update(`id:${paymentId};request-id:${requestId};ts:${ts};`)
    .digest('hex')
  const type = opts.type ?? 'payment'
  const headers = new Headers({ 'x-request-id': requestId, 'content-type': 'application/json' })
  if (opts.signature !== null) headers.set('x-signature', opts.signature ?? `ts=${ts},v1=${v1}`)
  const req = await createLocalReq({}, payload)
  return Object.assign(req, {
    headers,
    url: `http://localhost:3000/api/payments/mercadopago/webhooks?data.id=${paymentId}&type=${type}`,
    data: { type, action: 'payment.updated', data: { id: paymentId } },
  })
}
