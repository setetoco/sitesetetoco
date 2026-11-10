import { describe, expect, test } from 'vitest'

import {
  groupVariantsByProduct,
  idOf,
  isVariantInStock,
  type StockVariant,
} from '@/lib/product/stock'

/**
 * Regra única de variação e estoque (home, catálogo e página de produto): uma
 * variação tem estoque se está à venda (`fromPriceCents`: publicada, fora da
 * lixeira, preço ativo > 0) e com estoque > 0; o produto com variações tem
 * estoque se ao menos uma variação tem.
 */

const variant = (overrides: Partial<StockVariant> = {}): StockVariant => ({
  product: 7,
  _status: 'published',
  deletedAt: null,
  priceInBRLEnabled: true,
  priceInBRL: 4990,
  inventory: 3,
  ...overrides,
})

describe('idOf', () => {
  test('id numérico ou documento com id: o número', () => {
    expect(idOf(7)).toBe(7)
    expect(idOf({ id: 7 })).toBe(7)
  })

  test('texto, vazio ou documento sem id: undefined', () => {
    expect(idOf('7')).toBeUndefined()
    expect(idOf(null)).toBeUndefined()
    expect(idOf(undefined)).toBeUndefined()
    expect(idOf({})).toBeUndefined()
  })
})

describe('isVariantInStock', () => {
  test('à venda e com estoque: tem estoque', () => {
    expect(isVariantInStock(variant())).toBe(true)
  })

  test('sem preço, preço desativado ou preço 0: sem estoque', () => {
    expect(isVariantInStock(variant({ priceInBRL: null }))).toBe(false)
    expect(isVariantInStock(variant({ priceInBRLEnabled: false }))).toBe(false)
    expect(isVariantInStock(variant({ priceInBRL: 0 }))).toBe(false)
  })

  test('estoque 0 ou vazio: sem estoque', () => {
    expect(isVariantInStock(variant({ inventory: 0 }))).toBe(false)
    expect(isVariantInStock(variant({ inventory: null }))).toBe(false)
  })

  test('rascunho ou apagada: sem estoque', () => {
    expect(isVariantInStock(variant({ _status: 'draft' }))).toBe(false)
    expect(isVariantInStock(variant({ deletedAt: '2026-11-01T00:00:00.000Z' }))).toBe(false)
  })
})

describe('groupVariantsByProduct', () => {
  test('agrupa por produto (id ou documento) e ignora variação sem produto', () => {
    const a1 = variant({ product: 1 })
    const a2 = variant({ product: { id: 1 } as StockVariant['product'], inventory: 0 })
    const b1 = variant({ product: 2 })
    const orphan = variant({ product: undefined as unknown as StockVariant['product'] })

    const { byProduct } = groupVariantsByProduct([a1, b1, a2, orphan])

    expect([...byProduct.keys()]).toEqual([1, 2])
    expect(byProduct.get(1)).toEqual([a1, a2])
    expect(byProduct.get(2)).toEqual([b1])
  })

  test('só entra em inStock o produto com ao menos uma variação vendável com estoque', () => {
    const { inStock } = groupVariantsByProduct([
      variant({ product: 1, inventory: 0 }),
      variant({ product: 1, inventory: 2 }),
      variant({ product: 2, inventory: 0 }),
      variant({ product: 3, priceInBRL: 0 }),
      variant({ product: 4, _status: 'draft' }),
      variant({ product: 5, deletedAt: '2026-11-01T00:00:00.000Z' }),
    ])

    expect([...inStock]).toEqual([1])
  })
})
