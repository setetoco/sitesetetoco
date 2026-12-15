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

describe('Price: variações (Pix e parcelado) da configuração única', () => {
  test('Pix: preço com o desconto e o % escrito', () => {
    const { container } = render(<Price cents={1290} variant="pix" />)
    expect(text(container.firstElementChild)).toBe('R$ 12,26 no Pix (5% de desconto)')
  })

  test('Pix do total com frete: mostra o valor recebido sem recalcular e "(5% de desconto nos produtos)"', () => {
    const { container } = render(<Price cents={11500} variant="pixTotal" />)
    expect(text(container.firstElementChild)).toBe('R$ 115,00 no Pix (5% de desconto nos produtos)')
  })

  test('Pix do total com frete: "nos produtos)" não se separa na quebra de linha (espaço sem quebra)', () => {
    const { container } = render(<Price cents={11500} variant="pixTotal" />)
    const label = container.firstElementChild!.textContent ?? ''
    expect(label).toContain('nos\u00a0produtos)')
    // só esse espaço (e o do "R$"): o resto da linha quebra normalmente
    expect(label.split('\u00a0')).toHaveLength(3)
  })

  test('Pix curto (card): só o valor no Pix, o % fica para a página do produto', () => {
    const { container } = render(<Price cents={1290} variant="pixShort" />)
    expect(text(container.firstElementChild)).toBe('R$ 12,26 no Pix')
  })

  // Decreto 5.903/2006 (P-1146): o parcelado diz sempre o total.
  test('parcelado: "ou 3x de R$ … sem juros no cartão (total R$ …)"', () => {
    const { container } = render(<Price cents={10000} variant="installments" />)
    expect(text(container.firstElementChild)).toBe(
      'ou 3x de R$ 33,33 sem juros no cartão (total R$ 100,00)',
    )
  })

  test('parcelado abaixo do mínimo não mostra nada (nunca "1x")', () => {
    const { container } = render(<Price cents={900} variant="installments" />)
    expect(container.firstElementChild).toBeNull()
  })

  test('todas as variações em números tabulares', () => {
    const { container } = render(
      <>
        <Price cents={1290} />
        <Price cents={1290} variant="pix" />
        <Price cents={11500} variant="pixTotal" />
        <Price cents={10000} variant="installments" />
      </>,
    )
    for (const el of container.children) expect(el.className).toContain('tnum')
  })
})
