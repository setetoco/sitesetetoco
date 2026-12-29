import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { noteAccountChange } from '@/components/Account/signOutRequest'
import {
  forgetGuestCartNote,
  forgetPendingJoins,
  JOIN_STARTED_KEY,
  JOIN_TIMEOUT_MS,
  JOIN_TOTAL_TIMEOUT_MS,
  notedGuestCart,
  noteGuestCart,
  PENDING_JOIN_KEY,
  PENDING_JOIN_TTL_MS,
  resumeGuestJoin,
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

  // O "Sair" já tirou as junções do aparelho: a que falha depois traria de volta o segredo do carrinho.
  test.each([
    ['a conta sai em outra aba', true],
    ['outra entrada, sem saída', false],
  ])('%s com a junção no ar, e ela falha', async (_, left) => {
    guest()
    fetchMock.mockImplementation(async () => {
      noteAccountChange({ left })
      return new Response('{}', { status: 503 })
    })
    expect(await run()).toEqual({ status: 'failed' })
    expect(localStorage.getItem(PENDING_JOIN_KEY) === null).toBe(left)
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

  /** Uma resposta que só vem se o pedido não for abortado: `hang` nunca responde. */
  const hang = (_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) =>
      init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
    )
  /** A junção em andamento no relógio falso: avança e diz o resultado, se já veio. */
  function runOnFakeClock(userID = 9) {
    const { result } = renderHook(() => useJoinGuestCart())
    const state: { out?: unknown } = {}
    const running = result.current(userID).then((value) => (state.out = value))
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })
    return { state, running, advance }
  }

  // P-1176: a rota pode juntar depois do prazo da tela; antes de dizer "não conseguimos", a tela
  // pergunta de novo (a junção é a mesma: juntada, o convidado já não existe).
  test('a rota não responde no prazo e a 2ª pergunta também não: falha, o convidado fica guardado e o login segue', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    guest()
    fetchMock.mockImplementation(hang)
    const { state, running, advance } = runOnFakeClock()
    await advance(JOIN_TIMEOUT_MS - 1)
    expect(state.out).toBeUndefined()
    await advance(1)
    // passado o prazo, a mesma junção de novo, antes de avisar
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(state.out).toBeUndefined()
    await advance(JOIN_TIMEOUT_MS)
    await act(async () => void (await running))
    expect(state.out).toEqual({ status: 'failed' })
    expect(sent()).toEqual([
      { cartID: '41', secret: 'segredo-do-aparelho' },
      { cartID: '41', secret: 'segredo-do-aparelho' },
    ])
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', userID: '9' },
    ])
  })

  test.each([
    // juntou depois do prazo da tela: o convidado já não existe, e a tela fica quieta
    [404, { error: 'x' }, { status: 'none' }],
    [200, { ok: true, cartID: 7, adjusted: true }, { status: 'joined', adjusted: true }],
    [409, { error: 'x' }, { status: 'refused' }],
  ])(
    'a rota não responde no prazo e a 2ª pergunta responde %s: nunca "não conseguimos", nada guardado',
    async (status, body, expected) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      guest()
      fetchMock
        .mockImplementationOnce(hang)
        .mockImplementationOnce(async () => new Response(JSON.stringify(body), { status }))
      const { state, running, advance } = runOnFakeClock()
      await advance(JOIN_TIMEOUT_MS)
      await act(async () => void (await running))
      expect(state.out).toEqual(expected)
      expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
    },
  )

  // No navegador, o relógio anda alguns ms entre calcular o prazo total, armar o prazo da junção
  // e tratar a desistência: a 2ª pergunta não pode depender de sobrar o prazo cheio "exato".
  test('com alguns ms de atraso do navegador, a 2ª pergunta ainda vai ao servidor (P-1176)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    guest()
    fetchMock
      .mockImplementationOnce((url: string, init: RequestInit) => {
        // o relógio da página anda 5 ms além do prazo armado
        vi.setSystemTime(Date.now() + 5)
        return hang(url, init)
      })
      .mockImplementationOnce(
        async () => new Response(JSON.stringify({ error: 'x' }), { status: 404 }),
      )
    const { state, running, advance } = runOnFakeClock()
    await advance(JOIN_TIMEOUT_MS)
    await act(async () => void (await running))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(state.out).toEqual({ status: 'none' })
    expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  })

  test('a falha que não é de prazo (503) não pergunta de novo', async () => {
    guest()
    answer(503, { error: 'x' })
    expect(await run()).toEqual({ status: 'failed' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // P-1169: vários convidados guardados e o servidor lento: a entrada não espera a soma dos
  // prazos. Cada junção começa só com o prazo inteiro dela sobrando no prazo total; as outras
  // ficam guardadas, sem ir ao servidor.
  test('o prazo total da entrada: com 3 guardados e a rota sem responder, o login segue dentro de JOIN_TOTAL_TIMEOUT_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const savedAt = Date.now()
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify(
        ['41', '52', '63'].map((cartID) => ({
          cartID,
          secret: `s${cartID}`,
          userID: '9',
          savedAt,
        })),
      ),
    )
    fetchMock.mockImplementation(hang)
    const { state, running, advance } = runOnFakeClock()
    // o 1º sem resposta e a pergunta de novo dele: 2 prazos; os outros não cabem no que sobra
    await advance(2 * JOIN_TIMEOUT_MS - 1)
    expect(state.out).toBeUndefined()
    await advance(1)
    await act(async () => void (await running))
    expect(state.out).toEqual({ status: 'failed' })
    expect(JOIN_TOTAL_TIMEOUT_MS).toBeGreaterThan(2 * JOIN_TIMEOUT_MS)
    expect(JOIN_TOTAL_TIMEOUT_MS).toBeLessThan(3 * JOIN_TIMEOUT_MS)
    // o 1º e a 2ª pergunta dele; os outros nem foram ao servidor, e seguem guardados
    expect(sent().map((body: { cartID: string }) => body.cartID)).toEqual(['41', '41'])
    expect(
      JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!).map(
        (e: { cartID: string; savedAt: number }) => [e.cartID, e.savedAt],
      ),
    ).toEqual([
      ['41', savedAt],
      ['52', savedAt],
      ['63', savedAt],
    ])
  })
})

/**
 * A página pode recarregar ou fechar entre o login e a junção: a conta fica logada com o carrinho
 * de convidado ainda no aparelho, e o pagamento o recusa. Antes de pedir o login, a tela anota o
 * carrinho de convidado; a anotação sai quando a junção dele conclui, e o checkout a retoma.
 */
describe('a anotação do carrinho de convidado, antes do login', () => {
  const note = () => JSON.parse(localStorage.getItem(JOIN_STARTED_KEY) ?? 'null')

  test('com carrinho de convidado no aparelho: anota o id e o segredo, com a hora', () => {
    guest()
    noteGuestCart()
    expect(note()).toEqual({
      cartID: '41',
      secret: 'segredo-do-aparelho',
      savedAt: expect.any(Number),
    })
    expect(notedGuestCart()).toEqual({ cartID: '41', secret: 'segredo-do-aparelho' })
  })

  test('sem carrinho de convidado (nenhum, ou o da conta, sem segredo): a anotação anterior sai', () => {
    guest()
    noteGuestCart()
    localStorage.removeItem('cart_secret')
    noteGuestCart()
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
    guest()
    noteGuestCart()
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    noteGuestCart()
    expect(notedGuestCart()).toBeNull()
  })

  test('quem entrou foi o admin, que não compra: a anotação é esquecida', () => {
    guest()
    noteGuestCart()
    forgetGuestCartNote()
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test.each([
    [200, { ok: true, cartID: 7, adjusted: false }],
    [404, { error: 'x' }],
    [409, { error: 'x' }],
  ])('a junção da entrada concluiu (%s): a anotação sai', async (status, body) => {
    guest()
    noteGuestCart()
    answer(status, body)
    await run(9)
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test('a junção da entrada falhou: a anotação fica, e sai quando a loja aberta consegue juntar', async () => {
    guest()
    noteGuestCart()
    answer(503, { error: 'x' })
    await run(9)
    expect(notedGuestCart()).toEqual({ cartID: '41', secret: 'segredo-do-aparelho' })
    answer(200, { ok: true, cartID: 7, adjusted: false })
    await retryPendingJoins(9)
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test('a anotação é do último login pedido: outro carrinho que conclui não a apaga', async () => {
    localStorage.setItem(
      JOIN_STARTED_KEY,
      JSON.stringify({ cartID: '77', secret: 'outro', savedAt: Date.now() }),
    )
    guest()
    answer(200, { ok: true, cartID: 7, adjusted: false })
    await run(9)
    expect(notedGuestCart()).toEqual({ cartID: '77', secret: 'outro' })
  })

  test('"Sair": a anotação sai com as junções guardadas (leva o segredo do carrinho)', () => {
    guest()
    noteGuestCart()
    forgetPendingJoins()
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test.each([
    ['texto que não é JSON', 'x{'],
    ['sem o segredo', JSON.stringify({ cartID: '41', savedAt: Date.now() })],
    ['id que não é texto', JSON.stringify({ cartID: 41, secret: 's', savedAt: Date.now() })],
    ['sem a hora', JSON.stringify({ cartID: '41', secret: 's' })],
    [
      'de mais de 24 horas',
      JSON.stringify({
        cartID: '41',
        secret: 's',
        savedAt: Date.now() - PENDING_JOIN_TTL_MS - 1_000,
      }),
    ],
  ])('a anotação torta ou velha (%s) não vale', (_name, raw) => {
    localStorage.setItem(JOIN_STARTED_KEY, raw)
    expect(notedGuestCart()).toBeNull()
  })

  test('a junção retomada: a rota com o carrinho anotado, e a anotação sai', async () => {
    localStorage.setItem(
      JOIN_STARTED_KEY,
      JSON.stringify({ cartID: '41', secret: 's41', savedAt: Date.now() }),
    )
    // O aparelho já mostra o carrinho da conta: o de convidado só existe na anotação.
    localStorage.setItem('cart', '7')
    answer(200, { ok: true, cartID: 7, adjusted: true })
    expect(await resumeGuestJoin(9, { cartID: '41', secret: 's41' })).toEqual({
      status: 'settled',
      notice: { status: 'joined', adjusted: true },
    })
    expect(sent()).toEqual([{ cartID: '41', secret: 's41' }])
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test('duas retomadas da mesma junção ao mesmo tempo (a tela monta duas vezes): um pedido só', async () => {
    answer(200, { ok: true, cartID: 7, adjusted: false })
    const guestCart = { cartID: '41', secret: 's41' }
    const [first, second] = await Promise.all([
      resumeGuestJoin(9, guestCart),
      resumeGuestJoin(9, guestCart),
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(first).toEqual(second)
    // Terminada, a seguinte pergunta de novo (o "Tentar de novo").
    await resumeGuestJoin(9, guestCart)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test.each([
    [404, { status: 'none' }],
    [409, { status: 'refused' }],
  ])(
    'a retomada que acha %s: concluída (a página abre de novo), e a anotação sai',
    async (status, notice) => {
      localStorage.setItem(
        JOIN_STARTED_KEY,
        JSON.stringify({ cartID: '41', secret: 's41', savedAt: Date.now() }),
      )
      answer(status, { error: 'x' })
      expect(await resumeGuestJoin(9, { cartID: '41', secret: 's41' })).toEqual({
        status: 'settled',
        notice,
      })
      expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
    },
  )

  // Outra junção guardada da conta falha, e a do carrinho anotado entra: o carrinho da conta
  // mudou no servidor, e a página tem de abrir de novo. A que falhou segue guardada, quieta.
  test('uma guardada falha e a anotada entra: concluída, com o aviso do que entrou', async () => {
    const noted = { cartID: '41', secret: 's41' }
    localStorage.setItem(JOIN_STARTED_KEY, JSON.stringify({ ...noted, savedAt: Date.now() }))
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify([{ cartID: '12', secret: 's12', userID: '9', savedAt: Date.now() }]),
    )
    fetchMock.mockImplementation(async (_url, init) =>
      JSON.parse(init.body).cartID === '12'
        ? new Response('{}', { status: 503 })
        : new Response(JSON.stringify({ ok: true, cartID: 7, adjusted: false })),
    )
    expect(await resumeGuestJoin(9, noted)).toEqual({
      status: 'settled',
      notice: { status: 'joined', adjusted: false },
    })
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([{ cartID: '12' }])
  })

  test('a anotada falha e uma guardada entra: concluída também (o carrinho da conta mudou), e a anotação fica', async () => {
    const noted = { cartID: '41', secret: 's41' }
    localStorage.setItem(JOIN_STARTED_KEY, JSON.stringify({ ...noted, savedAt: Date.now() }))
    localStorage.setItem(
      PENDING_JOIN_KEY,
      JSON.stringify([{ cartID: '12', secret: 's12', userID: '9', savedAt: Date.now() }]),
    )
    fetchMock.mockImplementation(async (_url, init) =>
      JSON.parse(init.body).cartID === '41'
        ? new Response('{}', { status: 503 })
        : new Response(JSON.stringify({ ok: true, cartID: 7, adjusted: true })),
    )
    expect(await resumeGuestJoin(9, noted)).toEqual({
      status: 'settled',
      notice: { status: 'joined', adjusted: true },
    })
    expect(notedGuestCart()).toEqual(noted)
  })

  test('a retomada que falha: a anotação fica, e o convidado entra nas junções guardadas da conta', async () => {
    localStorage.setItem(
      JOIN_STARTED_KEY,
      JSON.stringify({ cartID: '41', secret: 's41', savedAt: Date.now() }),
    )
    answer(503, { error: 'x' })
    expect(await resumeGuestJoin(9, { cartID: '41', secret: 's41' })).toEqual({ status: 'failed' })
    expect(notedGuestCart()).toEqual({ cartID: '41', secret: 's41' })
    expect(JSON.parse(localStorage.getItem(PENDING_JOIN_KEY)!)).toMatchObject([
      { cartID: '41', secret: 's41', userID: '9' },
    ])
  })
})
