import type { CollectionConfig } from 'payload'

import { checkRole } from '@/access/utilities'
import { PAYMENT_SOURCES } from '@/payments/mercadopago/history'

/**
 * Histórico do pagamento (P-1130, R27): um evento por mudança de uma tentativa, gravado pelo
 * servidor (src/payments/mercadopago/history.ts), só de acréscimo: só o admin lê; ninguém
 * cria, muda nem apaga pela API.
 */
export const PaymentEvents: CollectionConfig = {
  slug: 'paymentEvents',
  labels: { singular: 'Evento de pagamento', plural: 'Histórico de pagamentos' },
  access: {
    read: ({ req }) => checkRole(['admin'], req.user),
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: {
    group: 'Loja',
    defaultColumns: ['createdAt', 'transaction', 'source', 'status', 'statusDetail'],
    description:
      'Cada mudança de uma tentativa de pagamento, só de acréscimo. Guardado por 5 anos.',
  },
  fields: [
    {
      name: 'transaction',
      type: 'relationship',
      relationTo: 'transactions',
      label: 'Tentativa',
      required: true,
      index: true,
    },
    {
      name: 'source',
      type: 'select',
      label: 'Origem',
      required: true,
      options: [...PAYMENT_SOURCES],
    },
    { name: 'status', type: 'text', label: 'Status da tentativa', required: true },
    { name: 'mpStatus', type: 'text', label: 'Status no Mercado Pago' },
    { name: 'statusDetail', type: 'text', label: 'Detalhe do status' },
    { name: 'paymentId', type: 'text', label: 'ID do pagamento' },
    // Só o nome dos campos (`status`, `mercadopago.statusDetail`), nunca o valor.
    { name: 'changes', type: 'text', label: 'Campos gravados' },
  ],
}
