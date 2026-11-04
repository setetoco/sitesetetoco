import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import Autoplay from 'embla-carousel-autoplay'
import React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
  CarouselPlayPause,
  useCarouselAutoplay,
  withoutAutoMotion,
} from '@/components/ui/carousel'

const plugin = (name: string) => ({ name }) as never

describe('carrossel com movimento reduzido', () => {
  test('tira o auto-scroll e deixa o autoplay parado até a pessoa pedir', () => {
    const plugins = [plugin('autoScroll'), Autoplay({ delay: 6000 }), plugin('classNames')]
    const kept = withoutAutoMotion(plugins, true)
    expect(kept?.map((p) => p.name)).toEqual(['autoplay', 'classNames'])
    expect(kept?.[0].options).toMatchObject({ delay: 6000, playOnInit: false })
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

/**
 * O jsdom não tem layout: cada slide ganha 100 px, um ao lado do outro, para o
 * Embla achar uma posição por slide e o autoplay real poder andar. A margem do
 * último slide vai inline nos slides (sem CSS, o jsdom devolve '' e o Embla faz NaN).
 */
function mockLayout() {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.dataset.slot !== 'carousel-item') return 0
    return Array.from(this.parentElement!.children).indexOf(this) * 100
  })
}

const DELAY = 6000

function renderCarousel({ autoplay = true, slides = ['1', '2', '3'] } = {}) {
  let api: CarouselApi
  render(
    React.createElement(
      Carousel,
      {
        plugins: autoplay
          ? [
              Autoplay({
                delay: DELAY,
                stopOnInteraction: false,
                stopOnMouseEnter: true,
                stopOnFocusIn: true,
              }),
            ]
          : undefined,
        setApi: (value: CarouselApi) => {
          api = value
        },
      },
      React.createElement(
        CarouselContent,
        null,
        slides.map((n) =>
          React.createElement(CarouselItem, { key: n, style: { marginRight: 0 } }, `slide ${n}`),
        ),
      ),
      React.createElement(CarouselPlayPause),
    ),
  )
  return {
    selected: () => api!.selectedScrollSnap(),
    viewport: () => api!.rootNode(),
    autoplay: () => api!.plugins().autoplay,
  }
}

/** Passa o tempo de um slide e deixa os microtasks rodarem. */
async function waitOneSlide() {
  await act(async () => {
    vi.advanceTimersByTime(DELAY + 100)
  })
}

/** O plugin volta a tocar quando o mouse sai: a pausa pedida tem que valer. */
async function hoverInAndOut(viewport: HTMLElement) {
  await act(async () => {
    fireEvent.mouseEnter(viewport)
    fireEvent.mouseLeave(viewport)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  mockLayout()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('<Carousel> com autoplay', () => {
  test('sem a preferência, anda sozinho e o botão nasce "Pausar"', async () => {
    mockReducedMotion(false)
    const carousel = renderCarousel()
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy()
    await waitOneSlide()
    expect(carousel.selected()).toBe(1)
  })

  test('"Pausar" para o carrossel, o rótulo vira "Reproduzir" e o mouse não religa', async () => {
    mockReducedMotion(false)
    const carousel = renderCarousel()
    const stop = vi.spyOn(carousel.autoplay(), 'stop')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
    })
    expect(stop).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reproduzir' })).toBeTruthy()
    await hoverInAndOut(carousel.viewport())
    await waitOneSlide()
    await waitOneSlide()
    expect(carousel.selected()).toBe(0)
  })

  test('com movimento reduzido, nada anda sozinho e o botão nasce "Reproduzir"', async () => {
    mockReducedMotion(true)
    const carousel = renderCarousel()
    expect(screen.getByRole('button', { name: 'Reproduzir' })).toBeTruthy()
    await hoverInAndOut(carousel.viewport())
    await waitOneSlide()
    expect(carousel.selected()).toBe(0)
  })

  test('com movimento reduzido, "Reproduzir" faz andar e o rótulo vira "Pausar"', async () => {
    mockReducedMotion(true)
    const carousel = renderCarousel()
    const play = vi.spyOn(carousel.autoplay(), 'play')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reproduzir' }))
    })
    expect(play).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy()
    await waitOneSlide()
    expect(carousel.selected()).toBe(1)
  })

  test('com um slide só, o plugin nem inicia e o botão não quebra', async () => {
    mockReducedMotion(true)
    renderCarousel({ slides: ['1'] })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reproduzir' }))
    })
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy()
  })

  test('useCarouselAutoplay dá o estado e o toggle para quem monta outro controle', async () => {
    mockReducedMotion(true)
    let state: ReturnType<typeof useCarouselAutoplay> | undefined
    function Probe() {
      state = useCarouselAutoplay()
      return null
    }
    render(
      React.createElement(
        Carousel,
        { plugins: [Autoplay({ delay: DELAY })] },
        React.createElement(
          CarouselContent,
          null,
          React.createElement(CarouselItem, { style: { marginRight: 0 } }, 'slide'),
        ),
        React.createElement(Probe),
      ),
    )
    expect(state).toMatchObject({ available: true, playing: false })
    await act(async () => state!.toggle())
    expect(state).toMatchObject({ available: true, playing: true })
  })

  test('sem autoplay, não há botão de pausa', () => {
    mockReducedMotion(false)
    renderCarousel({ autoplay: false })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
