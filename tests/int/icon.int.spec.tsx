import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { Icon, ICON_NAMES, ICON_SIZES, ICON_STROKE_PX } from '@/components/ui/icon'

afterEach(cleanup)

const svgOf = (container: HTMLElement) => container.querySelector('svg')!

describe('Icon: componente único de ícone', () => {
  test('três tamanhos: 16, 20 e 24 px (atributo e classe batem)', () => {
    expect(ICON_SIZES).toEqual({ sm: 16, md: 20, lg: 24 })
    for (const [size, px] of Object.entries(ICON_SIZES)) {
      const { container } = render(<Icon name="check" size={size as keyof typeof ICON_SIZES} />)
      const svg = svgOf(container)
      expect(svg.getAttribute('width')).toBe(String(px))
      expect(svg.getAttribute('height')).toBe(String(px))
      expect(svg.getAttribute('class')).toContain(`size-${px / 4}`)
      cleanup()
    }
  })

  test('uma espessura de traço só: 1,5 px na tela em qualquer tamanho', () => {
    expect(ICON_STROKE_PX).toBe(1.5)
    for (const px of Object.values(ICON_SIZES)) {
      const size = Object.keys(ICON_SIZES).find(
        (k) => ICON_SIZES[k as keyof typeof ICON_SIZES] === px,
      ) as keyof typeof ICON_SIZES
      const { container } = render(<Icon name="check" size={size} />)
      // viewBox 24: traço no desenho × (tamanho / 24) = traço na tela
      const stroke = Number(svgOf(container).getAttribute('stroke-width'))
      expect((stroke * px) / 24).toBeCloseTo(ICON_STROKE_PX, 5)
      cleanup()
    }
  })

  test('decorativo por padrão: oculto do leitor de tela', () => {
    const { container } = render(<Icon name="alert" />)
    expect(svgOf(container).getAttribute('aria-hidden')).toBe('true')
  })

  test('com rótulo, vira imagem com nome em PT-BR', () => {
    const { getByRole } = render(<Icon name="close" label="Fechar" />)
    expect(getByRole('img', { name: 'Fechar' }).tagName.toLowerCase()).toBe('svg')
  })

  test('heptagrama próprio no mesmo estilo: grade 24, traço e pontas do Lucide', () => {
    const { container } = render(<Icon name="heptagram" size="lg" />)
    const svg = svgOf(container)
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(svg.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.getAttribute('stroke-linejoin')).toBe('round')
    expect(svg.getAttribute('fill')).toBe('none')
    // {7/3}: 7 pontas, dentro da área útil do Lucide (2 px de respiro)
    const d = svg.querySelector('path')!.getAttribute('d')!
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(nums.length).toBe(14)
    for (const n of nums) {
      expect(n).toBeGreaterThanOrEqual(2)
      expect(n).toBeLessThanOrEqual(22)
    }
  })

  test('todo ícone do catálogo desenha', () => {
    for (const name of ICON_NAMES) {
      const { container } = render(<Icon name={name} />)
      expect(svgOf(container).children.length, name).toBeGreaterThan(0)
      cleanup()
    }
  })
})
