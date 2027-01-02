/**
 * Marcas de problema no pedido pago (`orders.stockIssue`), gravadas pela liquidação quando o pedido
 * nasce (`approve`, em src/payments/mercadopago/settle.ts), venha ela do aviso do Mercado Pago, da
 * tela ou da conferência periódica, e explicadas pelo alerta do admin. Sem código de servidor: o
 * alerta roda no navegador. O reembolso é manual até a etapa 15.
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
 * estornada), aprovou já com estorno parcial, ou aprovou um valor diferente do dela; o cartão em
 * análise há mais de 48 h que a conferência periódica não conseguiu cancelar, e o Pix em análise há
 * mais de 24 h; e o cartão aberto há mais de 1 h que ela não conseguiu cancelar ou conferir.
 */
export const ATTEMPT_ISSUES = {
  approvedWithoutOrder: 'aprovado sem pedido',
  amountMismatch: 'valor diferente',
  /**
   * Cartão em análise no MP há mais de 48 h que o MP não deixou cancelar (D-0107: o cartão marcado
   * não barra mais a compra), ou Pix em análise há mais de 24 h (item 2.9 da auditoria, que segue
   * barrando): a tentativa segue aberta.
   */
  longReview: 'análise longa',
  /**
   * Cartão aberto há mais de 1 h que a conferência periódica não conseguiu cancelar (pendente no
   * MP) ou conferir (numa situação que a loja não conhece, ou a leitura sem a referência dele): a
   * tentativa segue aberta e barrando, e o dono é avisado uma vez.
   */
  cardStuck: 'cartão parado',
} as const
export type AttemptIssue = (typeof ATTEMPT_ISSUES)[keyof typeof ATTEMPT_ISSUES]

/** Marcas de dinheiro recebido: a "análise longa" e o "cartão parado" não são (P-1160). */
const MONEY_ISSUES: ReadonlySet<string> = new Set([
  ATTEMPT_ISSUES.approvedWithoutOrder,
  ATTEMPT_ISSUES.amountMismatch,
])
export const isMoneyIssue = (issue: string | null | undefined): boolean =>
  MONEY_ISSUES.has(issue ?? '')

/**
 * O que o dono faz com o dinheiro recebido sem pedido: o final do alerta do painel e do e-mail das 2
 * marcas de dinheiro. Texto do dono (26/12/2026).
 */
export const HELD_MONEY_ADVICE =
  'A conta da cliente pode estar sem conseguir comprar. Reembolse o valor inteiro no Mercado Pago, e a loja libera sozinha.'

/**
 * O mesmo, no valor diferente ou que a loja não conseguiu ler: pode ser uma venda certa, e o
 * reembolso vem só depois de conferir, no alerta do painel e no e-mail `valor-diferente`, como no
 * `valor-ilegivel` (texto do dono, 31/12/2026).
 */
export const CHECKED_MONEY_ADVICE =
  'A conta da cliente pode estar sem conseguir comprar. Depois de conferir, se não for uma venda certa, reembolse o valor inteiro no Mercado Pago, e a loja libera sozinha.'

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

/**
 * Como mandar as provas de uma contestação (C3): pelo painel do Mercado Pago, uma vez só por caso.
 * Rascunho para o dono aprovar (decisão 5 da lista dos avisos).
 */
export const CHARGEBACK_EVIDENCE_ADVICE =
  'Junte tudo e mande de uma vez, pelo painel do Mercado Pago, até o prazo abaixo: pela documentação do Mercado Pago, as provas só podem ser enviadas uma vez por contestação.'

/** Acima deste valor (em centavos), a Proteção ao Vendedor pede também a nota fiscal (C3). */
export const INVOICE_EVIDENCE_ABOVE_CENTS = 45_000

/** O resultado de uma contestação, como a loja o lê na API de contestações (C2, P-2434). */
export const CHARGEBACK_OUTCOMES = ['aberta', 'ganha', 'perdida'] as const
export type ChargebackOutcome = (typeof CHARGEBACK_OUTCOMES)[number]

/**
 * O que o dono faz com o pedido do alerta de fraude do Mercado Pago (decisão 1a da lista dos
 * avisos, D-0115): o final do alerta do painel. Rascunho para o dono aprovar (decisão 5).
 */
export const FRAUD_ALERT_ADVICE =
  'Confira o pagamento no painel do Mercado Pago. Se for fraude, reembolse o valor inteiro lá. Se você conferir e a compra for boa, marque "Conferi a compra: liberar o pedido" e salve.'

/**
 * O que o dono faz com a desistência da cliente: o final do alerta do painel e do e-mail dele. O
 * pedido que ainda não saiu não sai. Texto do dono (01/01/2027).
 */
export const WITHDRAWAL_ADVICE =
  'Se ainda não enviou o pedido, não envie: reembolse o valor inteiro no painel do Mercado Pago. Se já enviou, confira se está dentro dos 7 dias a partir do recebimento, combine a devolução com ela (o frete da volta é da loja) e reembolse no painel do Mercado Pago. O estoque não volta sozinho: ajuste quando o produto voltar.'
