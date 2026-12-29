// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { settleAt } from '@/lib/auth/steadyTime'

/** A resposta que só sai quando o tempo mínimo dela passou, contado do começo do pedido. */
describe('settleAt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
  })
  afterEach(() => vi.useRealTimers())

  /** Devolve se a espera já acabou, sem depender de quanto tempo de verdade passou. */
  const waiting = (startedAt: number, floorMs: number) => {
    const state = { done: false }
    void settleAt(startedAt, floorMs).then(() => (state.done = true))
    return state
  }

  test('o trabalho levou menos que o mínimo: espera só o que falta', async () => {
    const state = waiting(10_000 - 300, 1_000)
    await vi.advanceTimersByTimeAsync(699)
    expect(state.done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(state.done).toBe(true)
  })

  test.each([
    ['exatamente o mínimo', 1_000],
    ['mais que o mínimo', 4_000],
  ])('o trabalho levou %s: não espera nada', async (_name, took) => {
    const state = waiting(10_000 - took, 1_000)
    // Nenhum relógio armado, nem de 0 ms.
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.done).toBe(true)
  })
})
