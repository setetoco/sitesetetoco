/**
 * Marcas de problema no pedido pago (`orders.stockIssue`), gravadas pelo webhook
 * (src/payments/mercadopago/settle.ts) e explicadas pelo alerta do admin. Sem
 * código de servidor: o alerta roda no navegador. Estorno é a etapa 15.
 */

/** Pedido pago sem estoque. */
export const STOCK_ISSUE = 'sem estoque — reembolsar'
/** Carrinho já comprado por outra tentativa: o cliente pagou 2×, o pedido nasce sem baixar estoque. */
export const DOUBLE_PAYMENT = 'pagamento em dobro — reembolsar'
