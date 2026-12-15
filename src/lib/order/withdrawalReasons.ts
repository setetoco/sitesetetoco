/**
 * Os motivos da desistência (decisão 3 da parte 5): uma lista curta e opcional (a lei não pede
 * motivo). Defeito e troca ficam no contato. Sem dependência: o campo do pedido
 * (src/plugins/index.ts), a rota e a tela usam. Textos provisórios: entram no lote do passo 12.
 */
export const WITHDRAWAL_REASONS = {
  'mudei-de-ideia': 'Mudei de ideia',
  'comprei-errado': 'Comprei o item errado',
  'achei-outro': 'Encontrei em outro lugar',
  outro: 'Outro motivo',
} as const

export type WithdrawalReason = keyof typeof WITHDRAWAL_REASONS
