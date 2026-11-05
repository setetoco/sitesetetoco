import type { PaymentAdapter } from '@payloadcms/plugin-ecommerce/types'
import type { GroupField } from 'payload'

import { PaymentError } from './amount'
import { mercadoPagoGateway, type MercadoPagoGateway } from './client'
import { initiatePayment } from './initiatePayment'
import { webhookEndpoint } from './webhook'

/** Dados do Mercado Pago gravados na transação (só leitura no admin). */
const group: GroupField = {
  name: 'mercadopago',
  type: 'group',
  label: 'Mercado Pago',
  admin: { condition: (data) => data?.paymentMethod === 'mercadopago' },
  fields: [
    {
      name: 'paymentId',
      type: 'text',
      label: 'ID do pagamento',
      index: true,
      admin: { readOnly: true },
    },
    {
      // UUID da tentativa: vai ao MP como `external_reference` e chave de idempotência.
      name: 'reference',
      type: 'text',
      label: 'Referência no Mercado Pago',
      index: true,
      admin: { readOnly: true },
    },
    {
      name: 'paymentMethodId',
      type: 'text',
      label: 'Meio de pagamento',
      admin: { readOnly: true },
    },
    { name: 'statusDetail', type: 'text', label: 'Detalhe do status', admin: { readOnly: true } },
  ],
}

/**
 * Adaptador do Mercado Pago (API de Payments) para o plugin de e-commerce.
 * O pedido só nasce no webhook, quando o MP aprova: a confirmação pelo
 * navegador (`confirmOrder`) fica desligada.
 */
export function mercadoPagoAdapter(
  opts: { gateway?: () => MercadoPagoGateway } = {},
): PaymentAdapter {
  const gateway = opts.gateway ?? mercadoPagoGateway
  return {
    name: 'mercadopago',
    label: 'Mercado Pago',
    group,
    initiatePayment: initiatePayment(gateway),
    confirmOrder: async () => {
      throw new PaymentError('O pedido é confirmado pelo Mercado Pago.', 409)
    },
    endpoints: [webhookEndpoint(gateway)],
  }
}
