import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useCartActions } from '@/components/Cart/useCartActions'
import type { Cart, User } from '@/payload-types'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 9, tarefa 5: as ações do carrinho conferem o resultado pelo próprio
 * carrinho depois que o provider do plugin termina, porque o plugin engole todo
 * erro (`addItem`, `incrementItem`, `decrementItem`, `removeItem` nunca lançam).
 *
 * O provider falso abaixo segue a ordem do provider real
 * (`node_modules/@payloadcms/plugin-ecommerce/dist/react/provider/index.js`):
 * `isLoading` vira `true` no começo, o `setCart` só acontece se o pedido deu
 * certo, e o `isLoading` volta a `false` no `finally`. Sem carrinho (`cartID`),
 * o `addItem` cria um (`create`) e as outras ações saem cedo, sem tocar no
 * `isLoading`. Ao montar, busca o carrinho salvo (chave `cart`) sem tocar no
 * `isLoading`; se não acha, apaga a chave e não redesenha. O pedido ao servidor
 * é o `server` (cada teste diz o carrinho que volta, ou falha).
 */
type Item = NonNullable<Cart['items']>[number]

const server = vi.hoisted(() => vi.fn<(action: string, ...args: unknown[]) => Promise<Cart>>())
const fake = vi.hoisted(() => ({ useCart: (): unknown => undefined }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({ useCart: () => fake.useCart() }))

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/ui/sonner', () => ({
  toast: { success: toasts.success, error: toasts.error },
}))

// O login da loja (`src/providers/Auth`): `user` `undefined` enquanto o
// `/users/me` não responde; depois `null` (convidado) ou o cliente.
const auth = vi.hoisted(() => ({ current: { user: null as User | null | undefined } }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth.current }))

const PluginContext = createContext<unknown>(null)
function useFakeCart() {
  return use(PluginContext)
}
fake.useCart = useFakeCart

function FakeEcommerceProvider({ initial, children }: { initial?: Cart; children: ReactNode }) {
  const [cart, setCart] = useState<Cart | undefined>(initial)
  const [cartID, setCartID] = useState(initial?.id)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (localStorage.getItem('cart') === null) return
    server('restore').then(
      (saved) => {
        setCart(saved)
        setCartID(saved.id)
      },
      () => {
        localStorage.removeItem('cart')
        setCart(undefined)
        setCartID(undefined)
      },
    )
  }, [])

  async function request(action: string, ...args: unknown[]) {
    setIsLoading(true)
    try {
      const answer = await server(action, ...args)
      setCart(answer)
      setCartID(answer.id)
    } catch {
      // o plugin engole o erro: o carrinho fica como estava
    } finally {
      setIsLoading(false)
    }
  }

  async function onLine(action: string, lineId: string) {
    if (!cartID) return
    await request(action, lineId)
  }

  const value = {
    cart,
    isLoading,
    addItem: (item: unknown, quantity = 1) => request(cartID ? 'add' : 'create', item, quantity),
    incrementItem: (lineId: string) => onLine('increment', lineId),
    decrementItem: (lineId: string) => onLine('decrement', lineId),
    removeItem: (lineId: string) => onLine('remove', lineId),
  }
  return <PluginContext value={value}>{children}</PluginContext>
}

const cartWith = (...items: Item[]): Cart => ({
  id: 1,
  items,
  updatedAt: '2026-11-11T00:00:00.000Z',
  createdAt: '2026-11-11T00:00:00.000Z',
})

const vela = (quantity: number): Item => ({ id: 'linha-vela', product: 3, quantity })
const guiaBranca = (quantity: number): Item => ({
  id: 'linha-guia',
  product: 5,
  variant: 9,
  quantity,
})

/** As ações do hook e o carrinho que o provider mostra no mesmo desenho. */
function renderActions(initial?: Cart) {
  return renderHook(
    () => ({ ...useCartActions(), cart: (useFakeCart() as { cart?: Cart }).cart }),
    {
      wrapper: ({ children }) => (
        <FakeEcommerceProvider initial={initial}>{children}</FakeEcommerceProvider>
      ),
    },
  )
}

/**
 * O hook em cada linha do carrinho (o jeito errado de usar, ver o JSDoc do
 * hook): a linha que sai do carrinho leva o hook junto.
 */
function renderActionsPerLine(initial: Cart) {
  const actionsOf = new Map<string, ReturnType<typeof useCartActions>>()
  function Line({ lineId }: { lineId: string }) {
    const actions = useCartActions()
    useEffect(() => {
      actionsOf.set(lineId, actions)
    })
    return null
  }
  function Lines() {
    const { cart } = useFakeCart() as { cart?: Cart }
    return cart?.items?.map((item) => <Line key={item.id} lineId={item.id ?? ''} />)
  }
  render(
    <FakeEcommerceProvider initial={initial}>
      <Lines />
    </FakeEcommerceProvider>,
  )
  return actionsOf
}

/** Espera a ação voltar (falha em 1 s se ela ficar pendurada). */
async function finished<T>(action: Promise<T>): Promise<T> {
  const outcome: { value?: T; done: boolean } = { done: false }
  void action.then((value) => Object.assign(outcome, { value, done: true }))
  await waitFor(() => expect(outcome.done).toBe(true))
  return outcome.value as T
}

/**
 * Começa a ação e espera ela voltar. Não dá para esperar dentro do `act`: ele
 * só desenha no fim, e a ação espera justamente o desenho com o carrinho novo.
 */
async function settle<T>(start: () => Promise<T>): Promise<T> {
  let action!: Promise<T>
  act(() => {
    action = start()
  })
  return finished(action)
}

const stockAnswer = { produtos: { '3': 1 }, variacoes: { '9': 0 } }
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  server.mockReset()
  server.mockRejectedValue(new Error('engolido pelo plugin'))
  toasts.success.mockReset()
  toasts.error.mockReset()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(Response.json(stockAnswer))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('localStorage', memoryStorage())
  auth.current = { user: null }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useCartActions: adicionar', () => {
  test('o plugin engole a falha (carrinho igual): toast de erro, sem sucesso, false', async () => {
    const { result } = renderActions(cartWith(vela(1)))

    const ok = await settle(() => result.current.add({ product: 3 }))

    expect(ok).toBe(false)
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('o item entra: "Item adicionado ao carrinho.", true, sem erro', async () => {
    server.mockResolvedValueOnce(cartWith(vela(2)))
    const { result } = renderActions(cartWith(vela(1)))

    const ok = await settle(() => result.current.add({ product: 3 }))

    expect(ok).toBe(true)
    expect(server).toHaveBeenCalledWith('add', { product: 3, variant: undefined }, 1)
    expect(toasts.success).toHaveBeenCalledWith('Item adicionado ao carrinho.')
    expect(toasts.error).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('1º item, carrinho que ainda não existe: entra com a variação e a quantidade pedidas', async () => {
    server.mockResolvedValueOnce(cartWith(guiaBranca(2)))
    const { result } = renderActions()

    const ok = await settle(() => result.current.add({ product: 5, variant: 9 }, { quantity: 2 }))

    expect(ok).toBe(true)
    expect(server).toHaveBeenCalledWith('create', { product: 5, variant: 9 }, 2)
  })

  test('outro item muda, mas não o pedido: é falha', async () => {
    server.mockResolvedValueOnce(cartWith(vela(1), guiaBranca(2)))
    const { result } = renderActions(cartWith(vela(1), guiaBranca(1)))

    const ok = await settle(() => result.current.add({ product: 3 }))

    expect(ok).toBe(false)
  })

  test('`quiet` (o "Desfazer"): entra sem toast de sucesso', async () => {
    server.mockResolvedValueOnce(cartWith(vela(1)))
    const { result } = renderActions(cartWith())

    const ok = await settle(() => result.current.add({ product: 3 }, { quiet: true }))

    expect(ok).toBe(true)
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('falha busca o estoque atual do item pedido e das linhas', async () => {
    const { result } = renderActions(cartWith(guiaBranca(1)))

    await settle(() => result.current.add({ product: 3 }))

    expect(fetchMock).toHaveBeenCalledWith('/carrinho/estoque?produtos=3&variacoes=9')
    expect(result.current.stock).toEqual(stockAnswer)
  })
})

describe('useCartActions: quantidade e remover', () => {
  test('`increment` sem mudança: toast de quantidade e pede a rota de estoque', async () => {
    const { result } = renderActions(cartWith(vela(1), guiaBranca(1)))

    const ok = await settle(() => result.current.increment('linha-vela'))

    expect(ok).toBe(false)
    expect(server).toHaveBeenCalledWith('increment', 'linha-vela')
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível mudar a quantidade. O estoque pode ter mudado.',
    )
    expect(fetchMock).toHaveBeenCalledWith('/carrinho/estoque?produtos=3&variacoes=9')
    expect(result.current.stock).toEqual(stockAnswer)
  })

  test('`increment` que sobe: true, sem toast', async () => {
    server.mockResolvedValueOnce(cartWith(vela(2)))
    const { result } = renderActions(cartWith(vela(1)))

    const ok = await settle(() => result.current.increment('linha-vela'))

    expect(ok).toBe(true)
    expect(toasts.error).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('`decrement` sem mudança: toast de quantidade; que desce: true', async () => {
    const { result } = renderActions(cartWith(vela(2)))

    expect(await settle(() => result.current.decrement('linha-vela'))).toBe(false)
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível mudar a quantidade. O estoque pode ter mudado.',
    )

    server.mockResolvedValueOnce(cartWith(vela(1)))
    expect(await settle(() => result.current.decrement('linha-vela'))).toBe(true)
    expect(toasts.error).toHaveBeenCalledTimes(1)
  })

  test('`remove` sem mudança: "Não foi possível remover o item. Tente de novo."', async () => {
    const { result } = renderActions(cartWith(vela(1)))

    const ok = await settle(() => result.current.remove('linha-vela'))

    expect(ok).toBe(false)
    expect(server).toHaveBeenCalledWith('remove', 'linha-vela')
    expect(toasts.error).toHaveBeenCalledWith('Não foi possível remover o item. Tente de novo.')
  })

  test('`remove` que tira a linha: true, sem toast', async () => {
    server.mockResolvedValueOnce(cartWith(guiaBranca(1)))
    const { result } = renderActions(cartWith(vela(1), guiaBranca(1)))

    const ok = await settle(() => result.current.remove('linha-vela'))

    expect(ok).toBe(true)
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('sucesso depois de uma falha descarta o estoque buscado (o carrinho novo já traz o atual)', async () => {
    const { result } = renderActions(cartWith(vela(1)))
    await settle(() => result.current.increment('linha-vela'))
    expect(result.current.stock).toEqual(stockAnswer)

    server.mockResolvedValueOnce(cartWith())
    await settle(() => result.current.remove('linha-vela'))

    expect(result.current.stock).toBeUndefined()
  })
})

/**
 * Enquanto o carrinho salvo ainda está sendo buscado, o plugin não tem `cartID`:
 * um `addItem` nessa hora cria OUTRO carrinho, que a restauração depois
 * sobrescreve (item perdido). O `add` espera pela mesma regra do `useCartState`
 * e só segue com o carrinho na tela ou com a falta dele confirmada; passado o
 * prazo (`error`) a resposta ainda pode chegar, então ele é recusado.
 */
describe('useCartActions: adicionar enquanto o carrinho salvo é restaurado', () => {
  /** A restauração fica em aberto; devolve como respondê-la. */
  function restoring() {
    localStorage.setItem('cart', '1')
    const restore: { answer: (cart: Cart) => void; fail: () => void } = {
      answer: () => undefined,
      fail: () => undefined,
    }
    server.mockImplementationOnce(
      () =>
        new Promise<Cart>((resolve, reject) => {
          restore.answer = resolve
          restore.fail = () => reject(new Error('carrinho não encontrado'))
        }),
    )
    return restore
  }

  function start<T>(action: () => Promise<T>): Promise<T> {
    let started!: Promise<T>
    act(() => {
      started = action()
    })
    return started
  }

  const flush = () => act(async () => {})

  test('espera a restauração (`pending`), sem criar outro carrinho; depois entra no restaurado', async () => {
    const restore = restoring()
    server.mockResolvedValueOnce(cartWith(vela(2)))
    const { result } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    await flush()
    expect(result.current.pending).toBe(true)
    expect(server.mock.calls).toEqual([['restore']])

    act(() => restore.answer(cartWith(vela(1))))

    expect(await finished(action)).toBe(true)
    expect(server.mock.calls).toEqual([['restore'], ['add', { product: 3, variant: undefined }, 1]])
    expect(toasts.success).toHaveBeenCalledWith('Item adicionado ao carrinho.')
    expect(result.current.pending).toBe(false)
  })

  test('o `add` falha depois da espera: compara com o carrinho restaurado, não com o de antes', async () => {
    const restore = restoring()
    const { result } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    act(() => restore.answer(cartWith(vela(1))))

    expect(await finished(action)).toBe(false)
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
  })

  test('o carrinho salvo não existe mais (o plugin apaga a chave): o `add` segue e cria um', async () => {
    const restore = restoring()
    server.mockResolvedValueOnce(cartWith(vela(1)))
    const { result } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    restore.fail()

    expect(await finished(action)).toBe(true)
    expect(server).toHaveBeenLastCalledWith('create', { product: 3, variant: undefined }, 1)
  })

  test('a restauração não responde no prazo do `useCartState`: o `add` que esperava é recusado, sem criar outro carrinho', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    restoring()
    const { result } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    act(() => vi.advanceTimersByTime(9_000))
    await flush()
    expect(result.current.pending).toBe(true)
    expect(toasts.error).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1_000))

    expect(await finished(action)).toBe(false)
    expect(server.mock.calls).toEqual([['restore']])
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('depois do prazo (`error`) o `add` é recusado sem pedir nada ao plugin; a restauração que chega depois acha o carrinho intacto', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const restore = restoring()
    const { result } = renderActions()
    act(() => vi.advanceTimersByTime(10_000))

    expect(await settle(() => result.current.add({ product: 3 }))).toBe(false)
    expect(server.mock.calls).toEqual([['restore']])
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(toasts.success).not.toHaveBeenCalled()
    expect(result.current.pending).toBe(false)

    act(() => restore.answer(cartWith(vela(1), guiaBranca(1))))
    await waitFor(() => expect(result.current.cart).toEqual(cartWith(vela(1), guiaBranca(1))))

    // Com o carrinho restaurado na tela, o `add` volta a valer, e é nele que entra.
    server.mockResolvedValueOnce(cartWith(vela(2), guiaBranca(1)))
    expect(await settle(() => result.current.add({ product: 3 }))).toBe(true)
    expect(server.mock.calls).toEqual([['restore'], ['add', { product: 3, variant: undefined }, 1]])
  })

  test('login ainda respondendo: também espera; convidado sem carrinho, segue', async () => {
    auth.current = { user: undefined }
    server.mockResolvedValueOnce(cartWith(vela(1)))
    const { result, rerender } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    await flush()
    expect(server).not.toHaveBeenCalled()

    auth.current = { user: null }
    rerender()

    expect(await finished(action)).toBe(true)
    expect(server).toHaveBeenCalledWith('create', { product: 3, variant: undefined }, 1)
  })

  test('desmontado durante a espera: o `add` não é feito e o cliente é avisado', async () => {
    restoring()
    const { result, unmount } = renderActions()

    const action = start(() => result.current.add({ product: 3 }))
    unmount()

    expect(await finished(action)).toBe(false)
    expect(server.mock.calls).toEqual([['restore']])
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('useCartActions: sem carrinho o plugin sai cedo (nem toca no `isLoading`)', () => {
  test('`increment`: a ação volta mesmo assim, false e toast de quantidade', async () => {
    const { result } = renderActions()

    const ok = await settle(() => result.current.increment('linha-vela'))

    expect(ok).toBe(false)
    expect(server).not.toHaveBeenCalled()
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível mudar a quantidade. O estoque pode ter mudado.',
    )
    expect(result.current.pending).toBe(false)
  })

  test('`remove`: a ação volta mesmo assim, false e toast de remover', async () => {
    const { result } = renderActions()

    const ok = await settle(() => result.current.remove('linha-vela'))

    expect(ok).toBe(false)
    expect(server).not.toHaveBeenCalled()
    expect(toasts.error).toHaveBeenCalledWith('Não foi possível remover o item. Tente de novo.')
    expect(result.current.pending).toBe(false)
  })
})

describe('useCartActions: o componente do hook sai da tela no meio da ação', () => {
  test('desmontado com o pedido em andamento: a ação volta false, sem toast', async () => {
    let answer!: (cart: Cart) => void
    server.mockImplementationOnce(() => new Promise<Cart>((resolve) => (answer = resolve)))
    const { result, unmount } = renderActions(cartWith(vela(1)))

    let action!: Promise<boolean>
    act(() => {
      action = result.current.increment('linha-vela')
    })
    unmount()
    answer(cartWith(vela(2)))

    expect(await finished(action)).toBe(false)
    expect(toasts.error).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a linha removida leva o hook junto: o `remove` volta (false, resultado não visto), sem toast', async () => {
    server.mockResolvedValueOnce(cartWith(guiaBranca(1)))
    const actionsOf = renderActionsPerLine(cartWith(vela(1), guiaBranca(1)))

    const ok = await settle(() => actionsOf.get('linha-vela')!.remove('linha-vela'))

    expect(ok).toBe(false)
    expect(toasts.error).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('ação chamada depois de desmontado (o "Desfazer" de um toast): pede ao plugin e volta, sem toast', async () => {
    server.mockResolvedValueOnce(cartWith(vela(2)))
    const { result, unmount } = renderActions(cartWith(vela(1)))
    const { add } = result.current
    unmount()

    expect(await finished(add({ product: 3 }))).toBe(false)
    expect(server).toHaveBeenCalledWith('add', { product: 3, variant: undefined }, 1)
    expect(toasts.error).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
  })
})

describe('useCartActions: uma ação por vez', () => {
  test('segunda ação com uma em andamento é ignorada; `pending` enquanto isso', async () => {
    let answer!: (cart: Cart) => void
    server.mockImplementationOnce(() => new Promise<Cart>((resolve) => (answer = resolve)))
    const { result } = renderActions(cartWith(vela(1)))

    let first!: Promise<boolean>
    act(() => {
      first = result.current.increment('linha-vela')
    })
    expect(result.current.pending).toBe(true)

    let second!: Promise<boolean>
    act(() => {
      second = result.current.remove('linha-vela')
    })
    expect(await second).toBe(false)
    expect(server).toHaveBeenCalledTimes(1)

    act(() => answer(cartWith(vela(2))))
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(await first).toBe(true)
    expect(toasts.error).not.toHaveBeenCalled()
  })
})
