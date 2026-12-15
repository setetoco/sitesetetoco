/**
 * Motivos do "Ajustar estoque" (decisão 5 da parte 5). A venda não entra: ela tem o pedido.
 * Sem 'use client': o campo do painel e a coleção do histórico leem a mesma lista.
 */
export const STOCK_REASONS = [
  { value: 'entrada', label: 'Entrada (chegou mercadoria)' },
  { value: 'perda', label: 'Perda ou avaria' },
  { value: 'devolucao', label: 'Devolução de cliente' },
  { value: 'correcao', label: 'Correção de contagem' },
] as const

export type StockReason = (typeof STOCK_REASONS)[number]['value']
