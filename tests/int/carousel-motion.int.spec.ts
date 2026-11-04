import { cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  Carousel,
  CarouselContent,
  CarouselItem,
  withoutAutoMotion,
} from '@/components/ui/carousel'

const plugin = (name: string) => ({ name }) as never

describe('carrossel com movimento reduzido', () => {
  test('tira auto-scroll e autoplay quando o usuário pede menos movimento', () => {
    const plugins = [plugin('autoScroll'), plugin('autoplay'), plugin('classNames')]
    expect(withoutAutoMotion(plugins, true)?.map((p) => p.name)).toEqual(['classNames'])
  })

  test('mantém tudo quando não há preferência', () => {
    const plugins = [plugin('autoScroll'), plugin('classNames')]
    expect(withoutAutoMotion(plugins, false)?.map((p) => p.name)).toEqual([
      'autoScroll',
      'classNames',
    ])
  })

  test('sem plugins, segue sem plugins', () => {
    expect(withoutAutoMotion(undefined, true)).toBeUndefined()
  })
})

/** `matchMedia` do jsdom: só responde à consulta de movimento reduzido. */
function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

/** O jsdom não tem os observers que o Embla usa ao montar. */
class FakeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
window.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver

/** Plugin falso com a cara do autoplay do Embla: só interessa se `init` roda. */
const fakeAutoplay = () => ({ name: 'autoplay', options: {}, init: vi.fn(), destroy: vi.fn() })

afterEach(cleanup)

describe('<Carousel> montado', () => {
  test.each([
    ['com movimento reduzido, o autoplay nem inicia', true, 0],
    ['sem a preferência, o autoplay inicia', false, 1],
  ])('%s', (_, reduce, inits) => {
    mockReducedMotion(reduce)
    const autoplay = fakeAutoplay()
    render(
      React.createElement(
        Carousel,
        { plugins: [autoplay as never] },
        React.createElement(
          CarouselContent,
          null,
          React.createElement(CarouselItem, null, 'slide'),
        ),
      ),
    )
    expect(autoplay.init).toHaveBeenCalledTimes(inits)
  })
})
