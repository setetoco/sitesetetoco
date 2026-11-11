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

type Actions = ReturnType<typeof useCartActions>
type FakePlugin = { cart?: Cart; addItem: (item: unknown, quantity?: number) => Promise<void> }

/**
 * Dois componentes com o hook no mesmo provider (dois cards do catálogo, ou a
 * página do produto e o mini-carrinho), o plugin como outro componente o vê e
 * como tirar o 1º da tela.
 */
function renderTwoActions(initial?: Cart) {
  const on = {} as { first: Actions; second: Actions; plugin: FakePlugin; hideFirst: () => void }
  function Instance({ name }: { name: 'first' | 'second' }) {
    const actions = useCartActions()
    useEffect(() => {
      on[name] = actions
    })
    return null
  }
  function Page() {
    const plugin = useFakeCart() as FakePlugin
    const [firstShown, setFirstShown] = useState(true)
    useEffect(() => {
      on.plugin = plugin
      on.hideFirst = () => setFirstShown(false)
    })
    return (
      <>
        {firstShown && <Instance name="first" />}
        <Instance name="second" />
      </>
    )
  }
  render(
    <FakeEcommerceProvider initial={initial}>
      <Page />
    </FakeEcommerceProvider>,
  )
  return on
}

/** Começa a ação (o clique) sem esperar por ela. */
function start<T>(action: () => Promise<T>): Promise<T> {
  let started!: Promise<T>
  act(() => {
    started = action()
  })
  return started
}

/** Deixa andar o que já pode andar (promessas resolvidas e os desenhos delas). */
const flush = () => act(async () => {})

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
const settle = <T,>(action: () => Promise<T>): Promise<T> => finished(start(action))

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

  test('`state` (o do `useCartState`, para quem desenha o carrinho): `loading` enquanto o salvo chega, `ready` com ele na tela', async () => {
    const restore = restoring()
    const { result } = renderActions()
    expect(result.current.state).toBe('loading')

    act(() => restore.answer(cartWith(vela(1))))
    await waitFor(() => expect(result.current.state).toBe('ready'))
  })

  test('`state`: `error` quando o salvo não chega no prazo; `empty` sem nada a esperar', async () => {
    expect(renderActions().result.current.state).toBe('empty')

    vi.useFakeTimers({ shouldAdvanceTime: true })
    restoring()
    const { result } = renderActions()
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.state).toBe('error')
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

    const action = start(() => result.current.increment('linha-vela'))
    await waitFor(() => expect(server).toHaveBeenCalled())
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

/**
 * O provider do plugin é um só por página e as ações dele leem o id do carrinho
 * do estado: duas ao mesmo tempo criam dois carrinhos, ou uma grava por cima da
 * outra no servidor. Toda ação, de qualquer componente com o hook, espera a vez
 * numa fila só e parte do carrinho que a anterior deixou.
 */
describe('useCartActions: uma fila só para a página', () => {
  const addVela = ['add', { product: 3, variant: undefined }, 1]
  const addGuia = ['add', { product: 5, variant: 9 }, 1]

  /** Cada pedido fica em aberto; devolve como responder o mais antigo. */
  function openRequests() {
    const waiting: ((cart: Cart) => void)[] = []
    server.mockImplementation(() => new Promise<Cart>((resolve) => waiting.push(resolve)))
    return (cart: Cart) => act(() => waiting.shift()?.(cart))
  }

  /**
   * Um servidor que guarda o carrinho como o `add-item` do plugin: lê as linhas,
   * soma a nova e grava. Cada gravação espera o teste (`write`): dois pedidos
   * abertos juntos leram o mesmo carrinho e a 2ª gravação apaga o item da 1ª.
   */
  function storingServer(saved: Cart) {
    let stored = saved
    const writes: (() => void)[] = []
    server.mockImplementation((_action, item, quantity) => {
      const read = stored.items ?? []
      return new Promise<Cart>((resolve) =>
        writes.push(() => {
          stored = {
            ...stored,
            items: [...read, { ...(item as Item), quantity: Number(quantity) }],
          }
          resolve(stored)
        }),
      )
    })
    return { write: () => act(() => writes.shift()?.()) }
  }

  test('dois componentes adicionam durante a restauração: um pedido de cada vez, e os dois itens ficam no carrinho', async () => {
    localStorage.setItem('cart', '1')
    let restore!: (cart: Cart) => void
    const stored = storingServer(cartWith())
    server.mockImplementationOnce(() => new Promise<Cart>((resolve) => (restore = resolve)))
    const on = renderTwoActions()

    const first = start(() => on.first.add({ product: 3 }))
    const second = start(() => on.second.add({ product: 5, variant: 9 }))
    await flush()
    expect(on.first.pending).toBe(true)
    expect(on.second.pending).toBe(true)
    expect(server.mock.calls).toEqual([['restore']])

    act(() => restore(cartWith()))
    await waitFor(() => expect(server).toHaveBeenCalledTimes(2))
    await flush()
    // O 2º só é pedido depois que o 1º voltou.
    expect(server.mock.calls).toEqual([['restore'], addVela])
    expect(on.second.pending).toBe(true)

    stored.write()
    expect(await finished(first)).toBe(true)
    await waitFor(() => expect(server.mock.calls).toEqual([['restore'], addVela, addGuia]))
    stored.write()
    expect(await finished(second)).toBe(true)

    expect(on.plugin.cart?.items?.map((item) => item.product)).toEqual([3, 5])
    expect(toasts.success).toHaveBeenCalledTimes(2)
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('sem carrinho ainda, dois componentes adicionam juntos: um carrinho só (o 2º entra no que o 1º criou)', async () => {
    server.mockResolvedValueOnce(cartWith(vela(1)))
    server.mockResolvedValueOnce(cartWith(vela(1), guiaBranca(1)))
    const on = renderTwoActions()

    const first = start(() => on.first.add({ product: 3 }))
    const second = start(() => on.second.add({ product: 5, variant: 9 }))

    expect(await finished(first)).toBe(true)
    expect(await finished(second)).toBe(true)
    expect(server.mock.calls).toEqual([['create', { product: 3, variant: undefined }, 1], addGuia])
  })

  test('a ação atrás de uma que falha roda mesmo assim', async () => {
    server.mockRejectedValueOnce(new Error('engolido pelo plugin'))
    server.mockResolvedValueOnce(cartWith(vela(1), guiaBranca(2)))
    const on = renderTwoActions(cartWith(vela(1), guiaBranca(1)))

    const first = start(() => on.first.add({ product: 3 }))
    const second = start(() => on.second.add({ product: 5, variant: 9 }))

    expect(await finished(first)).toBe(false)
    expect(await finished(second)).toBe(true)
    expect(server.mock.calls).toEqual([addVela, addGuia])
    expect(toasts.error).toHaveBeenCalledTimes(1)
  })

  test('a ação atrás de uma que lança roda mesmo assim (a fila não trava)', async () => {
    toasts.error.mockImplementationOnce(() => {
      throw new Error('o toast quebrou')
    })
    server.mockRejectedValueOnce(new Error('engolido pelo plugin'))
    server.mockResolvedValueOnce(cartWith(vela(1), guiaBranca(2)))
    const on = renderTwoActions(cartWith(vela(1), guiaBranca(1)))

    const first = start(() => on.first.add({ product: 3 }).catch((error: Error) => error.message))
    const second = start(() => on.second.add({ product: 5, variant: 9 }))

    expect(await finished(first)).toBe('o toast quebrou')
    expect(await finished(second)).toBe(true)
    await waitFor(() => expect(on.first.pending).toBe(false))
  })

  test('o mesmo componente: a 2ª ação espera a vez (não é ignorada); `pending` até a última voltar', async () => {
    const answer = openRequests()
    const { result } = renderActions(cartWith(vela(1)))

    const first = start(() => result.current.increment('linha-vela'))
    const second = start(() => result.current.remove('linha-vela'))
    await waitFor(() => expect(server).toHaveBeenCalledTimes(1))
    await flush()
    expect(server.mock.calls).toEqual([['increment', 'linha-vela']])
    expect(result.current.pending).toBe(true)

    answer(cartWith(vela(2)))
    expect(await finished(first)).toBe(true)
    expect(result.current.pending).toBe(true)
    await waitFor(() =>
      expect(server.mock.calls).toEqual([
        ['increment', 'linha-vela'],
        ['remove', 'linha-vela'],
      ]),
    )
    answer(cartWith())

    expect(await finished(second)).toBe(true)
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('`pending` conta as ações do componente: a 1ª volta e ele segue ligado pela que ainda espera', async () => {
    localStorage.setItem('cart', '1')
    let restore!: (cart: Cart) => void
    server.mockImplementationOnce(() => new Promise<Cart>((resolve) => (restore = resolve)))
    server.mockResolvedValueOnce(cartWith(vela(1)))
    const { result } = renderActions()

    const first = start(() => result.current.increment('linha-vela'))
    const second = start(() => result.current.add({ product: 3 }))
    expect(await finished(first)).toBe(false)
    await flush()
    expect(server.mock.calls).toEqual([['restore']])
    expect(result.current.pending).toBe(true)

    act(() => restore(cartWith()))
    expect(await finished(second)).toBe(true)
    await waitFor(() => expect(result.current.pending).toBe(false))
  })

  test('quem estava na vez saiu da tela: a ação seguinte ainda parte do carrinho novo (um carrinho só)', async () => {
    server.mockResolvedValueOnce(cartWith(vela(1)))
    server.mockResolvedValueOnce(cartWith(vela(1), guiaBranca(1)))
    const on = renderTwoActions()

    const first = start(() => on.first.add({ product: 3 }))
    const second = start(() => on.second.add({ product: 5, variant: 9 }))
    act(() => on.hideFirst())

    expect(await finished(first)).toBe(false)
    expect(await finished(second)).toBe(true)
    expect(server.mock.calls).toEqual([['create', { product: 3, variant: undefined }, 1], addGuia])
    expect(toasts.error).not.toHaveBeenCalled()
  })

  test('o componente sai da tela com o `add` esperando atrás de outro: não é feito (criaria outro carrinho) e o cliente é avisado', async () => {
    const answer = openRequests()
    const on = renderTwoActions()

    const ahead = start(() => on.second.add({ product: 3 }))
    const behind = start(() => on.first.add({ product: 5, variant: 9 }))
    await waitFor(() => expect(server).toHaveBeenCalledTimes(1))
    act(() => on.hideFirst())
    answer(cartWith(vela(1)))

    expect(await finished(ahead)).toBe(true)
    expect(await finished(behind)).toBe(false)
    expect(server.mock.calls).toEqual([['create', { product: 3, variant: undefined }, 1]])
    expect(toasts.error).toHaveBeenCalledWith(
      'Não foi possível adicionar ao carrinho. Tente de novo.',
    )
  })

  test('plugin ocupado por fora do hook (outro componente): a ação espera ele ficar livre', async () => {
    const answer = openRequests()
    const on = renderTwoActions(cartWith(vela(1)))
    act(() => void on.plugin.addItem({ product: 5, variant: 9 }))

    const action = start(() => on.first.increment('linha-vela'))
    await flush()
    expect(server.mock.calls).toEqual([addGuia])

    answer(cartWith(vela(1), guiaBranca(1)))
    await waitFor(() => expect(server.mock.calls).toEqual([addGuia, ['increment', 'linha-vela']]))
    answer(cartWith(vela(2), guiaBranca(1)))

    expect(await finished(action)).toBe(true)
    expect(toasts.error).not.toHaveBeenCalled()
  })
})
