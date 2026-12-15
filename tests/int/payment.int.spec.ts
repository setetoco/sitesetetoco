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

  // A parcela que o Mercado Pago mostra no formulário do cartão e devolve em
  // `installment_amount` (medido no sandbox, 15/12/2026; decisão do dono: igualar).
  test('parcela que não fecha: o centavo mais próximo, como o Mercado Pago', () => {
    expect(installmentPlan(1000)).toEqual({ count: 2, installmentCents: 500 })
    expect(installmentPlan(1001)).toEqual({ count: 2, installmentCents: 501 })
    // o meio centavo em 2x: para cima, menos em R$ 10,03 (a conta do MP em reais, não em
    // centavos: 5,015 vira um tiquinho menos). Medidos no sandbox, 44 de 44.
    expect(installmentPlan(1003)).toEqual({ count: 2, installmentCents: 501 })
    expect(installmentPlan(1005)).toEqual({ count: 2, installmentCents: 503 })
    expect(installmentPlan(1499)).toEqual({ count: 2, installmentCents: 750 })
    expect(installmentPlan(3290)).toEqual({ count: 3, installmentCents: 1097 })
    expect(installmentPlan(5780)).toEqual({ count: 3, installmentCents: 1927 })
    expect(installmentPlan(10000)).toEqual({ count: 3, installmentCents: 3333 })
    expect(installmentPlan(10001)).toEqual({ count: 3, installmentCents: 3334 })
    expect(installmentPlan(10002)).toEqual({ count: 3, installmentCents: 3334 })
    // a soma das parcelas fica a no máximo 1 centavo do total (até 3 parcelas, cada uma a
    // meio centavo ou menos da conta exata)
    for (let cents = 1000; cents < 500000; cents += 7) {
      const plan = installmentPlan(cents)!
      expect(Math.abs(plan.installmentCents * plan.count - cents)).toBeLessThanOrEqual(1)
    }
  })

  test('só oferece o número de parcelas que respeita o mínimo de R$ 5,00', () => {
    expect(installmentPlan(1499)?.count).toBe(2)
    expect(installmentPlan(1500)).toEqual({ count: 3, installmentCents: 500 })
  })

  test('abaixo de 2 parcelas, não há parcelamento', () => {
    expect(installmentPlan(999)).toBeNull()
    expect(installmentPlan(0)).toBeNull()
  })
})

describe('orderTotals: Total e Pix com frete (regra única do carrinho e do pagamento)', () => {
  test('R$ 100 + frete R$ 20: total R$ 120, Pix R$ 115 (desconto só nos produtos)', () => {
    expect(orderTotals(10000, 2000)).toEqual({ totalCents: 12000, pixCents: 11500 })
  })

  test('sem frete: o subtotal e o pixPrice dele', () => {
    expect(orderTotals(1290, null)).toEqual({ totalCents: 1290, pixCents: pixPrice(1290) })
  })

  test('frete 0 é número, não null: soma zero e dá o mesmo que sem frete', () => {
    expect(orderTotals(10000, 0)).toEqual({ totalCents: 10000, pixCents: 9500 })
  })

  // As parcelas não são um campo à parte: é `installmentPlan` sobre o Total (um caminho só).
  test('parcelas = installmentPlan do total com frete: subtotal sem parcelamento passa a ter', () => {
    expect(installmentPlan(900)).toBeNull()
    expect(installmentPlan(orderTotals(900, 2000).totalCents)).toEqual({
      count: 3,
      installmentCents: 967,
    })
  })

  test('sempre centavos inteiros', () => {
    for (let cents = 0; cents < 5000; cents += 7) {
      const { totalCents, pixCents } = orderTotals(cents, 1999)
      expect(Number.isInteger(totalCents)).toBe(true)
      expect(Number.isInteger(pixCents)).toBe(true)
    }
  })
})
