import type { PaymentAdapter } from '@payloadcms/plugin-ecommerce/types'
import type { GroupField } from 'payload'

import { melhorEnvioEnv, viaCepBaseUrl } from '@/lib/shipping/env'
import { turnstileEnv } from '@/lib/turnstile'

import { PaymentError } from './amount'
import { mercadoPagoGateway, type MercadoPagoGateway } from './client'
import { type CheckoutDeps, initiatePayment } from './initiatePayment'
import { webhookEndpoint } from './webhook'

/** Rede de verdade e variáveis do ambiente (já validadas na subida). */
function defaultCheckoutDeps(): CheckoutDeps {
  const now = new Date()
  return {
    fetch,
    now: () => new Date(),
    turnstileSecret: turnstileEnv().secretKey,
    quote: { fetch, melhorEnvio: melhorEnvioEnv(), viaCepBaseUrl: viaCepBaseUrl(), now },
  }
}

/** Dados do Mercado Pago gravados na transação (só leitura no admin). */
const group: GroupField = {
  name: 'mercadopago',
  type: 'group',
  label: 'Mercado Pago',
  admin: { condition: (data) => data?.paymentMethod === 'mercadopago' },
  fields: [
    {
      // Um pagamento do MP é de uma tentativa só (P-1123): o banco recusa o 2º. Na produção,
      // o índice único entra com a migração da etapa 16 (D-0029).
      name: 'paymentId',
      type: 'text',
      label: 'ID do pagamento',
      unique: true,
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
    {
      // A última mudança da order lida que gravou o estorno ou a contestação (C4): a leitura mais
      // velha que chega depois não troca o detalhe nem a marca do pedido (settle.ts).
      name: 'issueReadAt',
      type: 'date',
      label: 'Leitura do estorno ou da contestação',
      admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
    },
    {
      // As pedidas na criação; a resposta do MP e a aprovação gravam as dele.
      name: 'installments',
      type: 'number',
      label: 'Parcelas',
      admin: { readOnly: true },
    },
    {
      // O `total_paid_amount` da order aprovada, em centavos (com juros, se houver; P-1125).
      name: 'paidAmount',
      type: 'number',
      label: 'Total pago no MP (centavos)',
      admin: { readOnly: true },
    },
    {
      // A Orders não tem `date_approved`: vale a última mudança da order lida como aprovada
      // (`last_updated_date`, settle.ts); sem ela, fica vazia.
      name: 'approvedAt',
      type: 'date',
      label: 'Aprovado em',
      admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
    },
  ],
}

/**
 * Adaptador do Mercado Pago (API de Orders) para o plugin de e-commerce.
 * O pedido só nasce no servidor, em `settlePayment` (settle.ts), a partir do pagamento
 * lido de volta do MP: pelo webhook ou pela conferência do checkout. A confirmação pelo
 * navegador (`confirmOrder`) fica desligada.
 */
export function mercadoPagoAdapter(
  opts: { gateway?: () => MercadoPagoGateway; checkoutDeps?: () => CheckoutDeps } = {},
): PaymentAdapter {
  const gateway = opts.gateway ?? mercadoPagoGateway
  return {
    name: 'mercadopago',
    label: 'Mercado Pago',
    group,
    initiatePayment: initiatePayment(gateway, opts.checkoutDeps ?? defaultCheckoutDeps),
    confirmOrder: async () => {
      throw new PaymentError('O pedido é confirmado pelo Mercado Pago.', 409)
    },
    endpoints: [webhookEndpoint(gateway)],
  }
}
