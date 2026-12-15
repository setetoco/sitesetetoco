import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access/isAdmin'
import { STOCK_REASONS } from '@/lib/stock/reasons'

/**
 * Histórico do estoque (decisão 5 da parte 5): um registro por "Ajustar estoque", com quem,
 * quando, quanto, o antes, o depois e o motivo. Gravado pelo servidor
 * (src/collections/Products/stockEndpoints.ts), só de acréscimo: só o admin lê; ninguém cria,
 * muda nem apaga pela API. A venda não entra aqui: ela está no pedido.
 */
export const StockMovements: CollectionConfig = {
  slug: 'stockMovements',
  labels: { singular: 'Ajuste de estoque', plural: 'Histórico do estoque' },
  access: {
    read: isAdmin,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: {
    group: 'Loja',
    defaultColumns: ['createdAt', 'itemTitle', 'delta', 'after', 'reason', 'user'],
    description: 'Cada ajuste do estoque feito no painel, só de acréscimo.',
  },
  // Quem ajustou fica: a conta com histórico não pode ser apagada (a coluna não aceita vazio).
  fields: [
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'products',
      label: 'Produto',
      index: true,
    },
    {
      name: 'variant',
      type: 'relationship',
      relationTo: 'variants',
      label: 'Variação',
      index: true,
    },
    // O nome na hora do ajuste: o registro continua dizendo qual item era se ele for apagado.
    { name: 'itemTitle', type: 'text', label: 'Item' },
    { name: 'delta', type: 'number', label: 'Quanto (+/−)', required: true },
    { name: 'before', type: 'number', label: 'Antes', required: true },
    { name: 'after', type: 'number', label: 'Depois', required: true },
    {
      name: 'reason',
      type: 'select',
      label: 'Motivo',
      required: true,
      options: STOCK_REASONS.map(({ value, label }) => ({ value, label })),
    },
    {
      name: 'user',
      type: 'relationship',
      relationTo: 'users',
      label: 'Quem ajustou',
      required: true,
    },
  ],
}
