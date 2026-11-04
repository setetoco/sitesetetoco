import { describe, expect, test } from 'vitest'

import { fromPriceCents } from '@/lib/productPrice'
import type { Product } from '@/payload-types'

/**
 * "A partir de" da vitrine (cartões de destaque, Task 9; bloco de produtos,
 * Task 10): o preço base de um produto publicado com preço ativo
 * (src/fields/price.ts), mesmo com variações; sem preço vendável, nada.
 */

const product = (overrides: Partial<Product> = {}) =>
  ({
    id: 7,
    title: 'Kit firmas',
    _status: 'published',
    priceInBRLEnabled: true,
    priceInBRL: 18990,
    enableVariants: false,
    ...overrides,
  }) as Product

describe('fromPriceCents', () => {
  test('produto publicado com preço ativo: o preço em centavos', () => {
    expect(fromPriceCents(product())).toBe(18990)
  })

  test('com variações, continua o preço base (a variação vale só na venda)', () => {
    const variants = { docs: [{ id: 1, priceInBRL: 990 }] } as Product['variants']
    expect(fromPriceCents(product({ enableVariants: true, variants }))).toBe(18990)
  })

  test('rascunho, apagado ou com o preço desativado: sem preço', () => {
    expect(fromPriceCents(product({ _status: 'draft' }))).toBeNull()
    expect(fromPriceCents(product({ _status: null }))).toBeNull()
    expect(fromPriceCents(product({ deletedAt: '2026-11-04T00:00:00.000Z' }))).toBeNull()
    expect(fromPriceCents(product({ priceInBRLEnabled: false }))).toBeNull()
  })

  test('preço ausente, zero, negativo ou quebrado: sem preço', () => {
    expect(fromPriceCents(product({ priceInBRL: null }))).toBeNull()
    expect(fromPriceCents(product({ priceInBRL: 0 }))).toBeNull()
    expect(fromPriceCents(product({ priceInBRL: -100 }))).toBeNull()
    expect(fromPriceCents(product({ priceInBRL: 10.5 }))).toBeNull()
  })
})
