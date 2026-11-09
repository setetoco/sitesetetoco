import { describe, expect, test } from 'vitest'

import { fromPriceCents, lowestPriceCents } from '@/lib/productPrice'
import type { Product, Variant } from '@/payload-types'

/**
 * "A partir de" da loja inteira (vitrine e cartões da home, catálogo): o preço
 * vendável de um produto publicado com preço ativo (src/fields/price.ts); com
 * variações, o menor preço vendável entre as variações publicadas (etapa 7,
 * decisão do dono: um produto nunca mostra dois preços). Sem preço vendável, nada.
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

type Sellable = Pick<Variant, '_status' | 'deletedAt' | 'priceInBRLEnabled' | 'priceInBRL'>

const variant = (overrides: Partial<Sellable> = {}): Sellable => ({
  _status: 'published',
  priceInBRLEnabled: true,
  priceInBRL: 990,
  ...overrides,
})

describe('lowestPriceCents', () => {
  test('sem variações: o preço do produto (as variações não contam)', () => {
    expect(lowestPriceCents(product(), [variant()])).toBe(18990)
  })

  test('com variações: o menor preço entre as publicadas (rascunho não conta)', () => {
    const variants = [variant({ priceInBRL: 990 }), variant({ _status: 'draft', priceInBRL: 790 })]
    expect(lowestPriceCents(product({ enableVariants: true }), variants)).toBe(990)
  })

  test('com variações e nenhuma vendável: o preço do produto', () => {
    const variants = [
      variant({ _status: 'draft', priceInBRL: 790 }),
      variant({ deletedAt: '2026-11-04T00:00:00.000Z', priceInBRL: 690 }),
      variant({ priceInBRLEnabled: false, priceInBRL: 590 }),
      variant({ priceInBRL: 0 }),
    ]
    expect(lowestPriceCents(product({ enableVariants: true }), variants)).toBe(18990)
    expect(lowestPriceCents(product({ enableVariants: true }), [])).toBe(18990)
  })

  test('produto fora da loja (rascunho ou apagado): sem preço, mesmo com variação vendável', () => {
    const draft = product({ enableVariants: true, _status: 'draft' })
    const deleted = product({ enableVariants: true, deletedAt: '2026-11-04T00:00:00.000Z' })
    expect(lowestPriceCents(draft, [variant()])).toBeNull()
    expect(lowestPriceCents(deleted, [variant()])).toBeNull()
  })
})
