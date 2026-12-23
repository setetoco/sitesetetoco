/**
 * Condições de pagamento num lugar só: a vitrine e o checkout leem daqui.
 * Valores provisórios até a decisão final do dono, antes do lançamento (escopo 9), com as taxas do painel do Mercado Pago.
 */
export const PAYMENT = {
  /** Desconto no Pix, em %. */
  pixDiscountPercent: 5,
  /** Parcelas sem juros no cartão. */
  maxInstallments: 3,
  /**
   * Parcela mínima, em centavos (mínimo da loja; o limite do Mercado Pago está por conferir,
   * P-1126).
   */
  minInstallmentCents: 500,
  /** Validade do código Pix, em minutos (decisão do dono, 03/11/2026). */
  pixExpirationMinutes: 60,
} as const

/**
 * Folga depois da validade do Pix: o relógio do MP pode estar atrás do nosso e um Pix
 * pago no último segundo leva um instante para aparecer como aprovado. O servidor não conta o
 * Pix como vencido antes dela (`pixExpired`), e o Pagamento segue conferindo o código vencido
 * por ela (item 2.1 da auditoria de 17/12/2026).
 */
export const PIX_EXPIRY_MARGIN_MS = 120_000

/** Preço no Pix, em centavos inteiros (meio centavo arredonda para cima). */
export function pixPrice(cents: number): number {
  return Math.round((cents * (100 - PAYMENT.pixDiscountPercent)) / 100)
}

export type InstallmentPlan = { count: number; installmentCents: number }

/**
 * Maior número de parcelas sem juros que respeita a parcela mínima. A parcela
 * mostrada é a do Mercado Pago, no centavo mais próximo: a mesma do formulário
 * do cartão e do `installment_amount` (R$ 32,90 em 3x: R$ 10,97; medido no
 * sandbox em 15/12/2026, decisão do dono). A conta é a do MP, em reais com
 * casas decimais: o meio centavo vai para cima, menos onde a fração binária
 * fica um tiquinho abaixo (R$ 10,03 em 2x = R$ 5,01; em centavos inteiros
 * daria R$ 5,02). Bateu nos 44 valores medidos; a documentação não diz a
 * regra, e o teste de rede compara com o MP. Em 3x não há meio centavo. A
 * soma pode passar ou faltar centavos; o total escrito ao lado (`Price`) é o
 * exato. Menos de 2 parcelas: sem parcelamento.
 */
export function installmentPlan(cents: number): InstallmentPlan | null {
  for (let count: number = PAYMENT.maxInstallments; count >= 2; count--) {
    if (cents / count >= PAYMENT.minInstallmentCents) {
      return { count, installmentCents: Math.round((cents / 100 / count) * 100) }
    }
  }
  return null
}

type OrderTotals = {
  totalCents: number
  pixCents: number
}

/**
 * Regra única do Total e do Pix do pedido (carrinho e pagamento): o desconto
 * do Pix vale só nos produtos, o frete entra cheio. Sem frete escolhido
 * (null), conta só os produtos. As parcelas são `installmentPlan` sobre o
 * `totalCents` daqui (com frete): quem mostra ou cobra chama essa função só.
 */
export function orderTotals(subtotalCents: number, shippingCents: number | null): OrderTotals {
  const shipping = shippingCents ?? 0
  return {
    totalCents: subtotalCents + shipping,
    pixCents: pixPrice(subtotalCents) + shipping,
  }
}
