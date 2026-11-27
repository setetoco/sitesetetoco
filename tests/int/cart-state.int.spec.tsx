import { readFileSync } from 'node:fs'
import path from 'node:path'

import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useEffect, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { hasSavedCart, useCartState } from '@/components/Cart/useCartState'
import type { Cart, User } from '@/payload-types'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 9, tarefa 5: o estado da página do carrinho enquanto ele carrega. O
 * provider do plugin não diz "terminei": sem carrinho salvo, `cart` fica
 * `undefined` para sempre, igual a enquanto busca. A decisão (spec,
 * "Carregando"): a chave `cart` do `localStorage` e o login.
 *
 * O `useAuth` da loja (`src/providers/Auth`): `user` `undefined` enquanto o
 * `/users/me` não responde; depois `null` (sem login; o `status` continua
 * `undefined`) ou o cliente, com `status: 'loggedIn'`.
 */
const shop = vi.hoisted(() => ({ cart: undefined as Cart | undefined }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useCart: () => ({ cart: shop.cart }),
}))

type AuthState = { status: 'loggedIn' | 'loggedOut' | undefined; user?: User | null }
const auth = vi.hoisted(() => ({ current: { status: undefined, user: null } as AuthState }))
vi.mock('@/providers/Auth', () => ({ useAuth: () => auth.current }))

const GUEST: AuthState = { status: undefined, user: null }
const AUTH_PENDING: AuthState = { status: undefined, user: undefined }

const cart = (items: NonNullable<Cart['items']>): Cart => ({
  id: 4,
  items,
  updatedAt: '2026-11-11T00:00:00.000Z',
  createdAt: '2026-11-11T00:00:00.000Z',
})

const customer = (cartIds: number[]): AuthState => ({
  status: 'loggedIn',
  user: {
    id: 2,
    email: 'cliente@exemplo.com.br',
    cart: { docs: cartIds },
    updatedAt: '2026-11-11T00:00:00.000Z',
    createdAt: '2026-11-11T00:00:00.000Z',
  } as User,
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', memoryStorage())
  shop.cart = undefined
  auth.current = GUEST
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('hasSavedCart', () => {
  test('o plugin instalado guarda o carrinho na chave `cart` (conferir ao atualizar o plugin)', () => {
    const provider = readFileSync(
      path.resolve('node_modules/@payloadcms/plugin-ecommerce/dist/react/provider/index.js'),
      'utf8',
    )
    expect(provider).toMatch(/const defaultLocalStorage = \{\s*key: 'cart'\s*\}/)
  })

  test('olha só a chave `cart`', () => {
    expect(hasSavedCart()).toBe(false)
    localStorage.setItem('cart_secret', 'segredo')
    expect(hasSavedCart()).toBe(false)
    localStorage.setItem('cart', '4')
    expect(hasSavedCart()).toBe(true)
  })

  test('`localStorage` bloqueado: false, sem lançar', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('O acesso ao armazenamento foi negado.', 'SecurityError')
      },
    })
    expect(hasSavedCart()).toBe(false)
  })
})

describe('useCartState', () => {
  test('sem login e sem a chave: `empty` na hora', () => {
    const { result } = renderHook(() => useCartState())
    expect(result.current.state).toBe('empty')
  })

  test('sem login e com a chave: `loading` até o `cart` chegar', () => {
    localStorage.setItem('cart', '4')
    const { result, rerender } = renderHook(() => useCartState())
    expect(result.current.state).toBe('loading')

    shop.cart = cart([{ id: 'linha', product: 3, quantity: 1 }])
    rerender()
    expect(result.current.state).toBe('ready')
  })

  test('o carrinho chega sem itens: `empty`', () => {
    localStorage.setItem('cart', '4')
    shop.cart = cart([])
    const { result } = renderHook(() => useCartState())
    expect(result.current.state).toBe('empty')
  })

  test('o plugin descarta a chave (carrinho não achado): `empty`, nunca erro', () => {
    localStorage.setItem('cart', '4')
    const { result, rerender } = renderHook(() => useCartState())
    expect(result.current.state).toBe('loading')

    localStorage.removeItem('cart')
    rerender()
    expect(result.current.state).toBe('empty')
  })

  test('o plugin descarta a chave sem redesenhar (carrinho apagado, segredo errado): `empty`, nunca erro', () => {
    localStorage.setItem('cart', '4')
    const { result } = renderHook(() => useCartState(10_000))
    expect(result.current.state).toBe('loading')

    // O `catch` do plugin: apaga a chave e chama setters que já eram `undefined`.
    localStorage.removeItem('cart')
    act(() => vi.advanceTimersByTime(250))
    expect(result.current.state).toBe('empty')

    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.state).toBe('empty')
  })

  test('a chave some depois do prazo: sai do `error` para `empty`', () => {
    localStorage.setItem('cart', '4')
    const { result } = renderHook(() => useCartState(10_000))
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.state).toBe('error')

    localStorage.removeItem('cart')
    act(() => vi.advanceTimersByTime(250))
    expect(result.current.state).toBe('empty')
  })

  test('com o carrinho na tela, a chave não é mais conferida', () => {
    localStorage.setItem('cart', '4')
    shop.cart = cart([{ id: 'linha', product: 3, quantity: 1 }])
    renderHook(() => useCartState())
    const read = vi.spyOn(localStorage, 'getItem')

    act(() => vi.advanceTimersByTime(5_000))
    expect(read).not.toHaveBeenCalled()
  })

  test('sem a chave não há o que conferir: a 1ª conferência é a última', () => {
    const { result } = renderHook(() => useCartState())
    act(() => vi.advanceTimersByTime(250))
    const read = vi.spyOn(localStorage, 'getItem')

    act(() => vi.advanceTimersByTime(5_000))
    expect(read).not.toHaveBeenCalled()
    expect(result.current.state).toBe('empty')
  })

  test('login ainda respondendo: `loading`, mesmo sem a chave', () => {
    auth.current = AUTH_PENDING
    const { result, rerender } = renderHook(() => useCartState())
    expect(result.current.state).toBe('loading')

    auth.current = GUEST
    rerender()
    expect(result.current.state).toBe('empty')
  })

  test('logado com carrinho na conta: `loading` até o usuário e o carrinho', () => {
    auth.current = AUTH_PENDING
    const { result, rerender } = renderHook(() => useCartState())
    expect(result.current.state).toBe('loading')

    auth.current = customer([4])
    rerender()
    expect(result.current.state).toBe('loading')

    shop.cart = cart([{ id: 'linha', product: 3, quantity: 2 }])
    rerender()
    expect(result.current.state).toBe('ready')
  })

  test('logado sem carrinho na conta e sem a chave: `empty`', () => {
    auth.current = customer([])
    const { result } = renderHook(() => useCartState())
    expect(result.current.state).toBe('empty')
  })

  test('passou o tempo sem resposta: `error`', () => {
    localStorage.setItem('cart', '4')
    const { result } = renderHook(() => useCartState(10_000))

    act(() => vi.advanceTimersByTime(9_999))
    expect(result.current.state).toBe('loading')
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state).toBe('error')
  })

  test('cada espera tem o próprio prazo: depois de um `error` que se resolveu, a próxima espera começa em `loading`', () => {
    localStorage.setItem('cart', '4')
    const { result, rerender } = renderHook(() => useCartState(10_000))
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.state).toBe('error')

    // O carrinho chega tarde; depois o plugin o zera (ou o login junta os carrinhos).
    shop.cart = cart([{ id: 'linha', product: 3, quantity: 1 }])
    rerender()
    expect(result.current.state).toBe('ready')
    shop.cart = undefined
    rerender()
    expect(result.current.state).toBe('loading')

    act(() => vi.advanceTimersByTime(9_999))
    expect(result.current.state).toBe('loading')
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state).toBe('error')
  })

  test('o carrinho chega antes do limite: nunca `error`', () => {
    localStorage.setItem('cart', '4')
    const { result, rerender } = renderHook(() => useCartState(10_000))
    act(() => vi.advanceTimersByTime(5_000))

    shop.cart = cart([{ id: 'linha', product: 3, quantity: 1 }])
    rerender()
    act(() => vi.advanceTimersByTime(10_000))
    expect(result.current.state).toBe('ready')
  })
})

/**
 * No dev, o StrictMode roda os efeitos do plugin de novo ao montar a página, e o
 * que grava a chave `cart` a apaga (o id do carrinho ainda não chegou); ela volta
 * com o carrinho. Aqui, um efeito acima do hook a apaga ao montar, depois da
 * hidratação e antes do 1º desenho que lê a chave.
 */
function DropsSavedCartKeyOnMount({ children }: { children: ReactNode }) {
  useEffect(() => localStorage.removeItem('cart'), [])
  return children
}

/** Abre a página pelo endereço (HTML do servidor e hidratação); `states` de cada desenho. */
function loadPage() {
  const states: string[] = []
  function Page() {
    states.push(useCartState(10_000).state)
    return null
  }
  // Elemento novo a cada desenho (o mesmo elemento o React não desenha de novo).
  const page = () => (
    <DropsSavedCartKeyOnMount>
      <Page />
    </DropsSavedCartKeyOnMount>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(page())
  document.body.append(container)
  states.length = 0
  const view = render(page(), { container, hydrate: true })
  return { states, rerender: () => view.rerender(page()) }
}

describe('useCartState — a chave apagada ao montar (StrictMode do dev)', () => {
  test('com a chave na hidratação: `loading` até o `cart` chegar, nunca `empty`', () => {
    localStorage.setItem('cart', '4')
    const { states, rerender } = loadPage()
    expect(localStorage.getItem('cart')).toBeNull()
    act(() => vi.advanceTimersByTime(1_000))
    expect(states.at(-1)).toBe('loading')
    expect(states).not.toContain('empty')

    shop.cart = cart([{ id: 'linha', product: 3, quantity: 1 }])
    rerender()
    expect(states.at(-1)).toBe('ready')
  })

  test('o carrinho não chega: `error` no prazo (no dev não dá para ver o plugin descartar a chave)', () => {
    localStorage.setItem('cart', '4')
    const { states } = loadPage()
    act(() => vi.advanceTimersByTime(9_999))
    expect(states.at(-1)).toBe('loading')
    act(() => vi.advanceTimersByTime(1))
    expect(states.at(-1)).toBe('error')
  })

  test('sem a chave na hidratação: `empty`', () => {
    const { states } = loadPage()
    expect(states.at(-1)).toBe('empty')
  })

  // A loja publicada não tem StrictMode: lá a chave que some ao montar é o plugin
  // descartando o carrinho, e a tela fica como antes da 13D1B.
  test('na produção a espera não existe: a chave apagada ao montar dá `empty` na hora, nunca `error`', () => {
    vi.stubEnv('NODE_ENV', 'production')
    localStorage.setItem('cart', '4')
    const { states } = loadPage()
    expect(localStorage.getItem('cart')).toBeNull()
    expect(states.at(-1)).toBe('empty')

    act(() => vi.advanceTimersByTime(10_000))
    expect(states.at(-1)).toBe('empty')
    expect(states).not.toContain('error')
  })
})
