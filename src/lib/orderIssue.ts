/**
 * Marcas de problema no pedido pago (`orders.stockIssue`), gravadas pelo webhook
 * (src/payments/mercadopago/settle.ts) e explicadas pelo alerta do admin. Sem
 * código de servidor: o alerta roda no navegador. Estorno é a etapa 15.
 */

/** Pedido pago sem estoque. */
export const STOCK_ISSUE = 'sem estoque — reembolsar'
/** Carrinho já comprado por outra tentativa: o cliente pagou 2×, o pedido nasce sem baixar estoque. */
export const DOUBLE_PAYMENT = 'pagamento em dobro — reembolsar'

/**
 * Marcas de dinheiro devolvido ou em disputa no pedido pago (`orders.paymentIssue`, D-0038),
 * gravadas pela liquidação quando o Mercado Pago muda o pagamento depois do pedido. O
 * reembolso e o que fazer com o pedido ficam com o dono (manual até a etapa 15).
 */
export const PAYMENT_ISSUES = {
  refunded: 'estornado',
  partiallyRefunded: 'estorno parcial',
  chargedBack: 'contestado',
} as const
export type PaymentIssue = (typeof PAYMENT_ISSUES)[keyof typeof PAYMENT_ISSUES]

/**
 * Marcas da tentativa paga no Mercado Pago que não virou pedido (`transactions.paymentIssue`,
 * P-1129, D-0045), gravadas pela liquidação com o aviso ao dono, uma vez (de novo só se o dinheiro
 * devolvido volta a aprovado): o MP aprovou uma tentativa já encerrada (cancelada, vencida ou
 * estornada), aprovou já com estorno parcial, ou aprovou um valor diferente do dela; e o cartão em
 * análise há mais de 48 h que a conferência periódica não conseguiu cancelar, e o Pix em análise há
 * mais de 24 h.
 */
export const ATTEMPT_ISSUES = {
  approvedWithoutOrder: 'aprovado sem pedido',
  amountMismatch: 'valor diferente',
  /**
   * Cartão em análise no MP há mais de 48 h que o MP não deixou cancelar (D-0043), ou Pix em
   * análise há mais de 24 h (item 2.9 da auditoria): a tentativa segue aberta.
   */
  longReview: 'análise longa',
} as const
export type AttemptIssue = (typeof ATTEMPT_ISSUES)[keyof typeof ATTEMPT_ISSUES]

/** Marcas de dinheiro recebido: a "análise longa" não é uma (P-1160). */
const MONEY_ISSUES: ReadonlySet<string> = new Set([
  ATTEMPT_ISSUES.approvedWithoutOrder,
  ATTEMPT_ISSUES.amountMismatch,
])
export const isMoneyIssue = (issue: string | null | undefined): boolean =>
  MONEY_ISSUES.has(issue ?? '')

/**
 * O que o dono faz com o dinheiro recebido sem pedido: o final do alerta do painel e do e-mail das 2
 * marcas de dinheiro. Texto do dono (24/12/2026).
 */
export const HELD_MONEY_ADVICE =
  'A conta da cliente pode estar sem conseguir comprar. Se ela já tem outro pedido pago desta compra, este pagamento é a mais: reembolse o valor inteiro no Mercado Pago, e a loja libera sozinha. Só preencha o campo "Pedido" da tentativa se existir um pedido para este pagamento.'

/**
 * O detalhe do MP no reembolso inteiro (`mercadopago.statusDetail`), gravado quando a loja o lê: a
 * tentativa com marca de dinheiro está resolvida, e a marca fica como registro.
 */
export const REFUNDED_DETAIL = 'refunded'

/**
 * Os detalhes do MP na contestação (`charged_back`): em andamento e as 2 resoluções, que a
 * documentação dele descreve de formas contrárias. Um detalhe fora desta lista não libera nada.
 */
export const DISPUTE_DETAILS: readonly string[] = ['in_process', 'settled', 'reimbursed']
