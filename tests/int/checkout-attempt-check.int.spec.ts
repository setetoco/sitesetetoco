import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { CHECK_WINDOW_MS, PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * P-1154 (item 4.3 da auditoria de 17/12/2026): o "Conferir" do Cartão só conclui "não
 * encontramos" depois que o servidor já não pode criar a tentativa do clique, contado do envio
 * dele (`attemptCheck.ts`). A hora do envio fica com o clique, na aba: o módulo recarregado
 * (remontagem, HMR) não cai nos 10 s e não diz "não encontramos" com o pedido ainda no servidor.
 * O pedido ao servidor é falso (sempre "nenhuma").
 */

const attempt = vi.hoisted(() => vi.fn())
vi.mock('@/components/Checkout/api', () => ({ fetchCheckoutAttempt: attempt }))

/** O módulo novo, como depois de recarregado (a memória dele começa vazia). */
const freshModule = async () => {
  vi.resetModules()
  return import('@/components/Checkout/attemptCheck')
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  attempt.mockReset()
  attempt.mockResolvedValue({ estado: 'nenhuma' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** O "Conferir" do clique: devolve como ele acabou e quando (ms depois do começo). */
async function confer(loaded: Awaited<ReturnType<typeof freshModule>>, click: string) {
  const started = Date.now()
  let ended: { result: unknown; after: number } | undefined
  void loaded
    .checkAttempt({ cartID: 42, click, signal: new AbortController().signal })
    .then((result) => (ended = { result, after: Date.now() - started }))
  for (let i = 0; i < 200 && !ended; i++) await vi.advanceTimersByTimeAsync(1_000)
  return ended
}

describe('a hora do envio do clique', () => {
  test('com o módulo recarregado depois do envio, o "Conferir" logo em seguida espera o prazo da tela mais 10 s do envio', async () => {
    ;(await freshModule()).markSent('clique-1')
    const reloaded = await freshModule()
    const ended = await confer(reloaded, 'clique-1')
    expect(ended?.result).toBe('none')
    expect(ended!.after).toBeGreaterThanOrEqual(PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS)
  })

  test('a conta saiu (401) → `signedOut` na hora, sem perguntar de novo', async () => {
    attempt.mockResolvedValue('signedOut')
    const ended = await confer(await freshModule(), 'clique-1')
    expect(ended).toEqual({ result: 'signedOut', after: 0 })
    expect(attempt).toHaveBeenCalledTimes(1)
  })

  test('sem envio guardado (outro clique), 10 s bastam', async () => {
    ;(await freshModule()).markSent('clique-1')
    const ended = await confer(await freshModule(), 'clique-2')
    expect(ended?.result).toBe('none')
    expect(ended!.after).toBeGreaterThanOrEqual(CHECK_WINDOW_MS)
    expect(ended!.after).toBeLessThan(CHECK_WINDOW_MS + 3_000)
  })

  test('o armazenamento bloqueado (lança): a hora fica na memória da aba, como antes', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => {
        throw new Error('bloqueado')
      },
      removeItem: () => undefined,
    })
    const check = await freshModule()
    expect(() => check.markSent('clique-1')).not.toThrow()
    const ended = await confer(check, 'clique-1')
    expect(ended?.result).toBe('none')
    expect(ended!.after).toBeGreaterThanOrEqual(PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS)
  })

  test('guarda só os últimos 20 cliques', async () => {
    const check = await freshModule()
    for (let i = 0; i < 21; i++) check.markSent(`clique-${i}`)
    const reloaded = await freshModule()
    // o mais velho saiu: 10 s bastam; o 2º mais velho segue guardado
    expect((await confer(reloaded, 'clique-0'))!.after).toBeLessThan(CHECK_WINDOW_MS + 3_000)
    expect((await confer(reloaded, 'clique-1'))!.after).toBeGreaterThanOrEqual(
      PAYMENT_DEADLINE_MS + CHECK_WINDOW_MS - 30_000,
    )
  })
})
