import { describe, expect, test } from 'vitest'

import { installmentPlan, orderTotals, PAYMENT, pixPrice } from '@/lib/payment'

describe('configuração de pagamento (fonte única para vitrine e checkout)', () => {
  test('valores provisórios: 5% no Pix, até 3x sem juros, parcela mínima de R$ 5,00, Pix vale 1 h', () => {
    expect(PAYMENT).toEqual({
      pixDiscountPercent: 5,
      maxInstallments: 3,
      minInstallmentCents: 500,
      pixExpirationMinutes: 60,
    })
  })
})

describe('pixPrice: desconto do Pix em centavos inteiros', () => {
  test.each([
    [1000, 950],
    [1290, 1226], // 1225,5 → arredonda para cima (meio centavo)
    [1999, 1899], // 1899,05 → 1899
    [1, 1], // 0,95 → 1
    [0, 0],
  ])('%i → %i', (cents, expected) => {
    expect(pixPrice(cents)).toBe(expected)
  })

  test('sempre inteiro', () => {
    for (let cents = 0; cents < 5000; cents += 7)
      expect(Number.isInteger(pixPrice(cents))).toBe(true)
  })
})

describe('installmentPlan: parcelas sem juros', () => {
  test('divide em até 3x', () => {
    expect(installmentPlan(9000)).toEqual({ count: 3, installmentCents: 3000 })
  })

  test('parcela que não fecha arredonda para baixo: "sem juros" nunca soma mais que o preço', () => {
    expect(installmentPlan(1000)).toEqual({ count: 2, installmentCents: 500 })
    expect(installmentPlan(10000)).toEqual({ count: 3, installmentCents: 3333 })
    expect(installmentPlan(10001)).toEqual({ count: 3, installmentCents: 3333 })
    expect(installmentPlan(10002)).toEqual({ count: 3, installmentCents: 3334 })
    for (let cents = 1000; cents < 20000; cents += 13) {
      const plan = installmentPlan(cents)!
      expect(plan.installmentCents * plan.count).toBeLessThanOrEqual(cents)
    }
  })

  test('só oferece o número de parcelas que respeita o mínimo de R$ 5,00', () => {
    expect(installmentPlan(1499)).toEqual({ count: 2, installmentCents: 749 })
    expect(installmentPlan(1500)).toEqual({ count: 3, installmentCents: 500 })
  })

  test('abaixo de 2 parcelas, não há parcelamento', () => {
    expect(installmentPlan(999)).toBeNull()
    expect(installmentPlan(0)).toBeNull()
  })
})

describe('orderTotals: Total, Pix e parcelas com frete (regra única do carrinho e do pagamento)', () => {
  test('R$ 100 + frete R$ 20: total R$ 120, Pix R$ 115 (desconto só nos produtos), 3x de R$ 40', () => {
    expect(orderTotals(10000, 2000)).toEqual({
      totalCents: 12000,
      pixCents: 11500,
      installments: { count: 3, installmentCents: 4000 },
    })
  })

  test('sem frete: igual ao de hoje (pixPrice e installmentPlan do subtotal)', () => {
    expect(orderTotals(1290, null)).toEqual({
      totalCents: 1290,
      pixCents: pixPrice(1290),
      installments: installmentPlan(1290),
    })
  })

  test('frete 0 é número, não null: soma zero e dá o mesmo que sem frete', () => {
    expect(orderTotals(10000, 0)).toEqual({
      totalCents: 10000,
      pixCents: 9500,
      installments: { count: 3, installmentCents: 3333 },
    })
  })

  test('parcelas sobre o total com frete: subtotal sem parcelamento passa a ter', () => {
    expect(installmentPlan(900)).toBeNull()
    expect(orderTotals(900, 2000).installments).toEqual({ count: 3, installmentCents: 966 })
  })

  test('sempre centavos inteiros', () => {
    for (let cents = 0; cents < 5000; cents += 7) {
      const { totalCents, pixCents } = orderTotals(cents, 1999)
      expect(Number.isInteger(totalCents)).toBe(true)
      expect(Number.isInteger(pixCents)).toBe(true)
    }
  })
})
