import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { PixMark } from '@/components/ui/pixMark'

afterEach(cleanup)

/**
 * Etapa 11, Tarefa 15: o símbolo do Pix (docs/04-frontend/design-system.md, Ícones 7). O desenho é o
 * da Simple Icons 16.38.1 (CC0), sem alteração: o `d` abaixo é o do arquivo.
 */
const SIMPLE_ICONS_PIX_D =
  'M5.283 18.36a3.505 3.505 0 0 0 2.493-1.032l3.6-3.6a.684.684 0 0 1 .946 0l3.613 3.613a3.504 3.504 0 0 0 2.493 1.032h.71l-4.56 4.56a3.647 3.647 0 0 1-5.156 0L4.85 18.36ZM18.428 5.627a3.505 3.505 0 0 0-2.493 1.032l-3.613 3.614a.67.67 0 0 1-.946 0l-3.6-3.6A3.505 3.505 0 0 0 5.283 5.64h-.434l4.573-4.572a3.646 3.646 0 0 1 5.156 0l4.559 4.559ZM1.068 9.422 3.79 6.699h1.492a2.483 2.483 0 0 1 1.744.722l3.6 3.6a1.73 1.73 0 0 0 2.443 0l3.614-3.613a2.482 2.482 0 0 1 1.744-.723h1.767l2.737 2.737a3.646 3.646 0 0 1 0 5.156l-2.736 2.736h-1.768a2.482 2.482 0 0 1-1.744-.722l-3.613-3.613a1.77 1.77 0 0 0-2.444 0l-3.6 3.6a2.483 2.483 0 0 1-1.744.722H3.791l-2.723-2.723a3.646 3.646 0 0 1 0-5.156'

const svgOf = (container: HTMLElement) => container.querySelector('svg')!

describe('PixMark', () => {
  test('decorativo por padrão: oculto do leitor, sem nome nem papel de imagem', () => {
    const { container } = render(<PixMark />)
    const svg = svgOf(container)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
    expect(svg.getAttribute('aria-label')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  })

  test('com `label`: imagem com o nome dado', () => {
    const { container } = render(<PixMark label="Pix" />)
    expect(screen.getByRole('img', { name: 'Pix' })).toBe(svgOf(container))
    expect(svgOf(container).getAttribute('aria-hidden')).toBeNull()
  })

  test('cor pelo token `marca-pix` e 24 px fixos (mínimo do manual)', () => {
    const { container } = render(<PixMark />)
    const svg = svgOf(container)
    expect(svg.getAttribute('class')!.split(' ').sort()).toEqual(
      ['shrink-0', 'size-6', 'text-marca-pix'].sort(),
    )
    expect(svg.getAttribute('fill')).toBe('currentColor')
  })

  // Marca do Banco Central: quem usa não muda o tamanho nem a cor (a posição é do pai).
  test('não aceita classes de quem usa: o tamanho e a cor seguem os fixos', () => {
    const { container } = render(
      // @ts-expect-error -- `className` não faz parte do contrato do `PixMark`
      <PixMark className="size-10 text-feedback-erro-texto" />,
    )
    expect(svgOf(container).getAttribute('class')!.split(' ').sort()).toEqual(
      ['shrink-0', 'size-6', 'text-marca-pix'].sort(),
    )
  })

  test('o desenho da Simple Icons sem alteração', () => {
    const { container } = render(<PixMark />)
    const svg = svgOf(container)
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    const paths = svg.querySelectorAll('path')
    expect(paths).toHaveLength(1)
    expect(paths[0].getAttribute('d')).toBe(SIMPLE_ICONS_PIX_D)
  })
})
