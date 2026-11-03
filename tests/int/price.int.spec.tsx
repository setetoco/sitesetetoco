import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { Price } from '@/components/store/Price'
import { formatBRL } from '@/lib/locale'

afterEach(cleanup)

const text = (el: Element | null) => el?.textContent?.replace(/\u00a0/g, ' ')

describe('formatBRL (centavos → R$)', () => {
  test.each([
    [123456, 'R$ 1.234,56'],
    [0, 'R$ 0,00'],
    [1290, 'R$ 12,90'],
    [5, 'R$ 0,05'],
  ])('%i → %s', (cents, expected) => {
    expect(formatBRL(cents).replace(/\u00a0/g, ' ')).toBe(expected)
  })
})

describe('Price', () => {
  test('valor único em centavos', () => {
    const { container } = render(<Price cents={1290} />)
    expect(text(container.firstElementChild)).toBe('R$ 12,90')
  })

  test('faixa de preço quando mínimo e máximo diferem', () => {
    const { container } = render(<Price minCents={1290} maxCents={4500} />)
    expect(text(container.firstElementChild)).toBe('R$ 12,90 – R$ 45,00')
  })

  test('faixa com mínimo igual ao máximo mostra um valor só', () => {
    const { container } = render(<Price minCents={1290} maxCents={1290} />)
    expect(text(container.firstElementChild)).toBe('R$ 12,90')
  })

  test('renderiza no elemento pedido', () => {
    const { container } = render(<Price cents={100} as="p" />)
    expect(container.firstElementChild?.tagName).toBe('P')
  })
})
