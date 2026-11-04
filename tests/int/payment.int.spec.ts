import { describe, expect, test } from 'vitest'

import { installmentPlan, PAYMENT, pixPrice } from '@/lib/payment'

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
