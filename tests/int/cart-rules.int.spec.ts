import { describe, expect, test } from 'vitest'

import { forSaleUnitCents, isValidQuantity, stockKeyOf, totalsByStockKey } from '@/lib/cart/rules'

/**
 * Regra única do item do carrinho (pagamento, trava de estoque e mini-carrinho):
 * a chave de estoque, o preço vendável do item e as unidades pedidas por item de
 * estoque.
 */

const forSale = {
  _status: 'published' as const,
  deletedAt: null,
  priceInBRLEnabled: true,
  priceInBRL: 5000,
}
const product = (overrides = {}) => ({ ...forSale, id: 3, enableVariants: false, ...overrides })
const withVariants = (overrides = {}) => product({ enableVariants: true, ...overrides })
/** Linha que não pede variação. */
const noVariant = { id: undefined, doc: null }
/** Linha que pede a variação 9, achada no banco. */
const variant = (overrides = {}) => ({
  id: 9,
  doc: { ...forSale, product: 3, priceInBRL: 4500, ...overrides },
})
/** Linha que pede a variação 9, que não existe mais (apagada, na lixeira). */
const missingVariant = { id: 9, doc: null }

describe('stockKeyOf', () => {
  test('sem variação, o estoque é do produto', () => {
    expect(stockKeyOf({ product: 3 })).toBe('products:3')
  })

  test('com variação, o estoque é da variação', () => {
    expect(stockKeyOf({ product: 3, variant: 9 })).toBe('variants:9')
  })
})

describe('totalsByStockKey', () => {
  test('soma as linhas da mesma variação (2 + 1 → 3)', () => {
    const totals = totalsByStockKey([
      { product: 3, variant: 9, quantity: 2 },
      { product: { id: 3 }, variant: { id: 9 }, quantity: 1 },
    ])
    expect(totals).toEqual(new Map([['variants:9', 3]]))
  })

  test('separa variações e produtos', () => {
    const totals = totalsByStockKey([
      { product: 3, variant: 9, quantity: 2 },
      { product: 3, variant: 10, quantity: 1 },
      { product: 4, quantity: 5 },
    ])
    expect(totals).toEqual(
      new Map([
        ['variants:9', 2],
        ['variants:10', 1],
        ['products:4', 5],
      ]),
    )
  })

  test('ignora linha sem produto válido', () => {
    const totals = totalsByStockKey([
      { product: null, quantity: 2 },
      { product: 'abc', variant: 9, quantity: 1 },
      { product: 4, quantity: 1 },
    ])
    expect(totals).toEqual(new Map([['products:4', 1]]))
  })
})

describe('isValidQuantity', () => {
  test.each([1, 2, 50])('%s vale: inteira, de 1 para cima', (quantity) => {
    expect(isValidQuantity(quantity)).toBe(true)
  })

  test.each([1.5, 0, -1, 0.5, NaN, Infinity, '2', null, undefined])('%s não vale', (quantity) => {
    expect(isValidQuantity(quantity)).toBe(false)
  })
})

describe('forSaleUnitCents', () => {
  test('produto sem variações: o preço do produto', () => {
    expect(forSaleUnitCents(product(), noVariant)).toBe(5000)
  })

  test('variação pedida que não existe mais: null (não vale o preço do produto)', () => {
    expect(forSaleUnitCents(product(), missingVariant)).toBeNull()
    expect(forSaleUnitCents(withVariants(), missingVariant)).toBeNull()
  })

  test('com variação: o preço da variação', () => {
    expect(forSaleUnitCents(withVariants(), variant())).toBe(4500)
  })

  test('produto em rascunho, na lixeira ou com preço desligado: null (com ou sem variação)', () => {
    for (const off of [
      { _status: 'draft' as const },
      { deletedAt: '2026-11-01T00:00:00.000Z' },
      { priceInBRLEnabled: false },
    ]) {
      expect(forSaleUnitCents(product(off), noVariant)).toBeNull()
      expect(forSaleUnitCents(withVariants(off), variant())).toBeNull()
    }
  })

  test('variação em rascunho, na lixeira ou com preço desligado: null', () => {
    expect(forSaleUnitCents(withVariants(), variant({ _status: 'draft' }))).toBeNull()
    expect(
      forSaleUnitCents(withVariants(), variant({ deletedAt: '2026-11-01T00:00:00.000Z' })),
    ).toBeNull()
    expect(forSaleUnitCents(withVariants(), variant({ priceInBRLEnabled: false }))).toBeNull()
  })

  test('variação de outro produto: null', () => {
    expect(forSaleUnitCents(withVariants(), variant({ product: 4 }))).toBeNull()
  })

  test('variação de produto com as variações desligadas: null', () => {
    expect(forSaleUnitCents(product(), variant())).toBeNull()
  })

  test('produto com variações sem variação: null', () => {
    expect(forSaleUnitCents(withVariants(), noVariant)).toBeNull()
  })
})
