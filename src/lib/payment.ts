/**
 * Condições de pagamento num lugar só: a vitrine e o checkout leem daqui.
 * Valores provisórios até a decisão final do dono, antes do lançamento (escopo 9), com as taxas do painel do Mercado Pago.
 */
export const PAYMENT = {
  /** Desconto no Pix, em %. */
  pixDiscountPercent: 5,
  /** Parcelas sem juros no cartão. */
  maxInstallments: 3,
  /** Parcela mínima, em centavos (mínimo aceito pelo Mercado Pago). */
  minInstallmentCents: 500,
  /** Validade do código Pix, em minutos (decisão do dono, 03/11/2026). */
  pixExpirationMinutes: 60,
} as const

/** Preço no Pix, em centavos inteiros (meio centavo arredonda para cima). */
export function pixPrice(cents: number): number {
  return Math.round((cents * (100 - PAYMENT.pixDiscountPercent)) / 100)
}

export type InstallmentPlan = { count: number; installmentCents: number }

/**
 * Maior número de parcelas sem juros que respeita a parcela mínima. A parcela
 * mostrada arredonda para baixo: "sem juros" nunca soma mais que o preço (os
 * centavos que sobram vão numa parcela). Menos de 2 parcelas: sem parcelamento.
 */
export function installmentPlan(cents: number): InstallmentPlan | null {
  for (let count: number = PAYMENT.maxInstallments; count >= 2; count--) {
    if (cents / count >= PAYMENT.minInstallmentCents) {
      return { count, installmentCents: Math.floor(cents / count) }
    }
  }
  return null
}

type OrderTotals = {
  totalCents: number
  pixCents: number
  installments: InstallmentPlan | null
}

/**
 * Regra única de Total, Pix e parcelas do pedido (carrinho e pagamento): o
 * desconto do Pix vale só nos produtos, o frete entra cheio; as parcelas são
 * sobre o total com frete. Sem frete escolhido (null), conta só os produtos.
 */
export function orderTotals(subtotalCents: number, shippingCents: number | null): OrderTotals {
  const shipping = shippingCents ?? 0
  const totalCents = subtotalCents + shipping
  return {
    totalCents,
    pixCents: pixPrice(subtotalCents) + shipping,
    installments: installmentPlan(totalCents),
  }
}
