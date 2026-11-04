import type { PaymentAdapterClient } from '@payloadcms/plugin-ecommerce/types'

/** Lado do navegador: só inicia o pagamento; quem confirma o pedido é o webhook. */
export function mercadoPagoAdapterClient(): PaymentAdapterClient {
  return { name: 'mercadopago', label: 'Mercado Pago', initiatePayment: true, confirmOrder: false }
}
