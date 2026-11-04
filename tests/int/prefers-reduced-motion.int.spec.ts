import { act, renderHook } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'

import { usePrefersReducedMotion } from '@/utilities/usePrefersReducedMotion'

/** `matchMedia` do jsdom: só responde à consulta de movimento reduzido; `set` avisa quem escuta `change`. */
function mockReducedMotion(matches: boolean) {
  const listeners = new Set<() => void>()
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia
  return {
    set(value: boolean) {
      matches = value
      listeners.forEach((listener) => listener())
    },
    listeners,
  }
}

describe('usePrefersReducedMotion', () => {
  test('lê a preferência e acompanha a mudança no meio da sessão', () => {
    const media = mockReducedMotion(false)
    const { result } = renderHook(() => usePrefersReducedMotion())
    expect(result.current).toBe(false)
    act(() => media.set(true))
    expect(result.current).toBe(true)
  })

  test('nasce verdadeiro quando a preferência já está ligada e solta o ouvinte ao desmontar', () => {
    const media = mockReducedMotion(true)
    const { result, unmount } = renderHook(() => usePrefersReducedMotion())
    expect(result.current).toBe(true)
    expect(media.listeners.size).toBe(1)
    unmount()
    expect(media.listeners.size).toBe(0)
  })
})
