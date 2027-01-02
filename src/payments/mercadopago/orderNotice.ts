import type { PayloadRequest } from 'payload'

import type { MercadoPagoGateway, PaymentResponse } from './client'
import { confirmHeldRefund } from './initiate/previousAttempts'
import { type SettleResult, settlePayment } from './settle'

/** O fim da leitura de uma order avisada pelo Mercado Pago. */
export type OrderNoticeResult =
  /** Lida e aplicada à tentativa dela (`settlePayment`). */
  | { status: 'settled'; result: SettleResult; payment: PaymentResponse }
  /**
   * A order não existe (404). A "Simular notificação" do painel manda um id fictício, e a Orders
   * responde 404 a um id numérico, a um texto qualquer e a um id bem formado que não existe
   * (medido em 05/12/2026): não há o que repetir.
   */
  | { status: 'not-found' }
  /** A leitura no Mercado Pago falhou: vale ler de novo. */
  | { status: 'read-failed'; error: unknown }
  /**
   * A liquidação falhou no banco e foi desfeita. A mensagem do erro repete os parâmetros da
   * consulta (CPF, e-mail, endereço da tentativa): só `safeErrorFields` vai ao log (P-1120).
   */
  | { status: 'settle-failed'; error: unknown }

/**
 * Lê a order `id` na API do Mercado Pago (nunca o status do corpo do aviso) e a aplica: liquida e,
 * na compra com dinheiro sem pedido, confere o reembolso. O aviso de order (webhook) e o de
 * contestação (a fila) passam por aqui: a mesma leitura, a mesma regra.
 */
export async function applyOrderNotice(
  req: PayloadRequest,
  gateway: MercadoPagoGateway,
  id: string,
): Promise<OrderNoticeResult> {
  let payment: PaymentResponse
  try {
    payment = await gateway.getPayment(id)
  } catch (error) {
    if ((error as { status?: unknown })?.status === 404) return { status: 'not-found' }
    return { status: 'read-failed', error }
  }
  try {
    const result = await settlePayment(req, payment)
    await confirmHeldRefund(req, gateway, payment)
    return { status: 'settled', result, payment }
  } catch (error) {
    return { status: 'settle-failed', error }
  }
}
