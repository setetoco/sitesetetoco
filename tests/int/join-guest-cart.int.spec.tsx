import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  JOIN_TIMEOUT_MS,
  PENDING_JOIN_KEY,
  PENDING_JOIN_TTL_MS,
  retryPendingJoins,
  useJoinGuestCart,
} from '@/components/Cart/useJoinGuestCart'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Parte 3.4 do checkout: depois do login, o navegador junta o carrinho de convidado deste
 * aparelho ao da conta pela rota da loja e tira o carrinho do aparelho do provider. O `onLogin`
 * do plugin nunca roda (guardado no render, ele ainda veria o segredo e faria as junções dele).
 */
const calls: string[] = []
const plugin = vi.hoisted(() => ({
  clearSession: () => {},
  onLogin: async () => {},
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useEcommerce: () => plugin }))

let fetchMock: ReturnType<typeof vi.fn>
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(async () => {
    calls.push('rota')
    return new Response(JSON.stringify(body), { status })
  })

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('localStorage', memoryStorage())
  plugin.clearSession = () => {
    calls.push('clearSession')
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
  }
  plugin.onLogin = async () => {
    calls.push('onLogin')
  }
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function run(userID: number | string = 9) {
  const { result } = renderHook(() => useJoinGuestCart())
  let out: Awaited<ReturnType<typeof result.current>> | undefined
  await act(async () => {
    out = await result.current(userID)
  })
  return out!
}
const guest = (id = '41', secret = 'segredo-do-aparelho') => {
  localStorage.setItem('cart', id)
  localStorage.setItem('cart_secret', secret)
}
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))

describe('junção do carrinho depois do login (useJoinGuestCart)', () => {
  test('com carrinho de convidado: a rota com id e segredo, depois o provider esquece o aparelho; o onLogin do plugin não roda', async () => {
    guest()
    answer(200, { ok: true, cartID: 7, adjusted: true })
    expect(await run()).toEqual({ status: 'joined', adjusted: true })
    expect(calls).toEqual(['rota', 'clearSession'])
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/conta/carrinho')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(sent()).toEqual([{ cartID: '41', secret: 'segredo-do-aparelho' }])
    expect(localStorage.getItem('cart_secret')).toBeNull()
  })

  test('sem carrinho de convidado: nem chama a rota', async () => {
    expect(await run()).toEqual({ status: 'none' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(calls).toEqual(['clearSession'])
  })

  test('carrinho da conta já aberto no aparelho (sem segredo): nem chama a rota', async () => {
    localStorage.setItem('cart', '41')
    expect(await run()).toEqual({ status: 'none' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test.each([
    [409, { status: 'refused' }],
    [404, { status: 'none' }],
  ])('a rota responde %s: segue com o carrinho da conta', async (status, expected) => {
    guest()
    answer(status, { error: 'x' })
    expect(await run()).toEqual(expected)
    expect(calls).toEqual(['rota', 'clearSession'])
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('200 com o corpo que não chega inteiro: juntou (a rota já gravou), nada guardado', async () => {
    guest()
    fetchMock.mockImplementation(async () => new Response('{"ok":tr', { status: 200 }))
    expect(await run()).toEqual({ status: 'joined', adjusted: false })
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('falha (503 ou sem rede): o convidado fica guardado, e a próxima entrada da mesma conta tenta de novo', async () => {
    guest()
    answer(503, { error: 'x' })
    expect(await run(9)).toEqual({ status: 'failed' })
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', secret: 'segredo-do-aparelho', userID: '9' },
    ])
    fetchMock.mockRejectedValueOnce(new TypeError('sem rede'))
    expect(await run(9)).toEqual({ status: 'failed' })
    expect(localStorage.getItem(PENDING_JOIN_KEY)).not.toBeNull()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    expect(await run(9)).toEqual({ status: 'joined', adjusted: false })
    expect(sent().at(-1)).toEqual({ cartID: '41', secret: 'segredo-do-aparelho' })
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('a junção guardada é só da conta que a tentou, e só por 24 horas', async () => {
    guest()
    answer(503, { error: 'x' })
    await run(9)
    answer(200, { ok: true, cartID: 7, adjusted: false })
    // Outra conta no mesmo aparelho: não leva o carrinho de quem tentou, nem apaga o guardado.
    expect(await run(10)).toEqual({ status: 'none' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', userID: '9' },
    ])
    // A mesma conta, depois do prazo: também não.
    answer(503, { error: 'x' })
    guest()
    await run(9)
    vi.useFakeTimers({ now: Date.now() + PENDING_JOIN_TTL_MS + 1_000, toFake: ['Date'] })
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const before = fetchMock.mock.calls.length
    expect(await run(9)).toEqual({ status: 'none' })
    expect(fetchMock.mock.calls.length).toBe(before)
  })

  test('a junção guardada e um carrinho novo do aparelho: as duas são tentadas', async () => {
    guest('41', 'segredo-antigo')
    answer(503, { error: 'x' })
    await run(9)
    guest('52', 'segredo-novo')
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const before = fetchMock.mock.calls.length
    expect(await run(9)).toEqual({ status: 'joined', adjusted: false })
    expect(sent().slice(before)).toEqual([
      { cartID: '41', secret: 'segredo-antigo' },
      { cartID: '52', secret: 'segredo-novo' },
    ])
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('a guardada e a do aparelho falham juntas: as duas ficam guardadas, com o prazo da 1ª falha', async () => {
    guest('41', 'segredo-antigo')
    answer(503, { error: 'x' })
    await run(9)
    const [first] = JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)
    guest('52', 'segredo-novo')
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] })
    fetchMock.mockRejectedValue(new TypeError('sem rede'))
    expect(await run(9)).toEqual({ status: 'failed' })
    const saved = JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)
    expect(saved).toMatchObject([
      { cartID: '41', secret: 'segredo-antigo', userID: '9', savedAt: first.savedAt },
      { cartID: '52', secret: 'segredo-novo', userID: '9' },
    ])
  })

  test('a guardada de uma conta fica quando outra conta entra e junta o seu', async () => {
    guest('41', 'segredo-de-a')
    answer(503, { error: 'x' })
    await run(9)
    guest('52', 'segredo-de-b')
    answer(200, { ok: true, cartID: 8, adjusted: false })
    expect(await run(10)).toEqual({ status: 'joined', adjusted: false })
    expect(sent().at(-1)).toEqual({ cartID: '52', secret: 'segredo-de-b' })
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', userID: '9' },
    ])
  })

  // A rota pode esperar as travas do carrinho e da conta (um pagamento em andamento) ou a rede
  // parar: o login não fica preso. Passado o prazo, é falha: o convidado fica guardado.
  test('a junção do login e a da loja aberta ao mesmo tempo: uma de cada vez, e nenhuma falha se perde', async () => {
    // A guardada (41) da tentativa da loja aberta demora; a do login (41 e o 52 do aparelho)
    // responde na hora. Juntas, a mais lenta gravaria a lista sem o 52, já fora do aparelho.
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify([{ cartID: '41', secret: 's41', userID: '9', savedAt: Date.now() }]),
    )
    guest('52', 's52')
    let call = 0
    fetchMock.mockImplementation(async () => {
      const delay = ++call === 1 ? 50 : 0
      await new Promise((resolve) => setTimeout(resolve, delay))
      return new Response('{}', { status: 503 })
    })
    const { result } = renderHook(() => useJoinGuestCart())
    await act(async () => {
      await Promise.all([retryPendingJoins(9), result.current(9)])
    })
    expect(
      JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!).map((e: { cartID: string }) => e.cartID),
    ).toEqual(['41', '52'])
  })

  test('a rota não responde no prazo: falha, o convidado fica guardado e o login segue', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    guest()
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        ),
    )
    const { result } = renderHook(() => useJoinGuestCart())
    let out: unknown
    const running = result.current(9).then((value) => (out = value))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS - 1)
    })
    expect(out).toBeUndefined()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      await running
    })
    expect(out).toEqual({ status: 'failed' })
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', userID: '9' },
    ])
  })
})
