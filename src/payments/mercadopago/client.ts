import { MercadoPagoConfig, Payment } from 'mercadopago'
import type { PaymentResponse } from 'mercadopago/dist/clients/payment/commonTypes'
import type { PaymentCreateRequest } from 'mercadopago/dist/clients/payment/create/types'
import type { PaymentSearchResult } from 'mercadopago/dist/clients/payment/search/types'

import { PaymentError } from './amount'

export type { PaymentCreateRequest, PaymentResponse, PaymentSearchResult }

/** O que o adaptador usa do Mercado Pago (API de Payments). Trocável nos testes. */
export type MercadoPagoGateway = {
  /** `meliSessionId`: identificação do aparelho (X-Meli-Session-Id); sem ela o pagamento segue. */
  createPayment(
    body: PaymentCreateRequest,
    idempotencyKey: string,
    opts?: { meliSessionId?: string },
  ): Promise<PaymentResponse>
  getPayment(id: string): Promise<PaymentResponse>
  /**
   * Cancela um pagamento ainda não aprovado (Pix pendente). Chave de idempotência nova
   * a cada chamada: cancelar duas vezes dá no mesmo, e uma chave repetida faria o MP
   * devolver de novo a falha passageira (5xx, 423) da 1ª tentativa.
   */
  cancelPayment(id: string): Promise<PaymentResponse>
  /** Pagamentos da tentativa (`external_reference`), mesmo os que nunca responderam. */
  searchPayments(externalReference: string): Promise<PaymentSearchResult[]>
}

/**
 * Cliente da API de Payments, só no servidor. O Access Token é lido na hora da
 * chamada (o app sobe sem ele) e nunca vai para mensagem de erro nem log.
 * Nunca `NEXT_PUBLIC_`: o Next não envia ao navegador variável sem esse prefixo.
 */
export function mercadoPagoGateway(): MercadoPagoGateway {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
  if (!accessToken) throw new PaymentError('Pagamento indisponível no momento.', 503)
  const payments = new Payment(new MercadoPagoConfig({ accessToken, options: { timeout: 10_000 } }))
  return {
    createPayment: (body, idempotencyKey, { meliSessionId } = {}) =>
      payments.create({
        body,
        requestOptions: { idempotencyKey, ...(meliSessionId ? { meliSessionId } : {}) },
      }),
    getPayment: (id) => payments.get({ id }),
    // Chave explícita: o SDK guarda as opções da chamada anterior no cliente e, sem ela,
    // repetiria aqui a chave do último pagamento criado.
    cancelPayment: (id) =>
      payments.cancel({ id, requestOptions: { idempotencyKey: crypto.randomUUID() } }),
    searchPayments: async (external_reference) =>
      (await payments.search({ options: { external_reference } })).results ?? [],
  }
}
