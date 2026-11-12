import { EcommerceProvider, useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Trava o patch do plugin (`patches/@payloadcms__plugin-ecommerce@3.92.1.patch`,
 * ver `docs/stack.md`): no 3.92.1 o `refreshCart()` do provider busca o carrinho
 * SEM o segredo do convidado (todas as outras leituras mandam `secret`), o
 * servidor recusa e ele lança. A loja depende dele para reler o carrinho que
 * mudou em outra aba (`useCartActions`).
 *
 * É o provider DE VERDADE do plugin instalado, com o `fetch` no lugar do
 * servidor: se o patch se perder (troca de versão do plugin), este arquivo
 * falha. Se o plugin corrigir isso sozinho, o patch sai e este arquivo fica.
 */
const CART_ID = 7
const GUEST_SECRET = 'segredo-do-convidado'

type Line = { id: string; product: number; quantity: number }
const cartWith = (quantity: number): { id: number; items: Line[] } => ({
  id: CART_ID,
  items: [{ id: 'linha-vela', product: 3, quantity }],
})

/** O servidor: quem está logado (dono do carrinho) e o carrinho de agora. */
const shop = { loggedIn: false, cart: cartWith(1) }
const fetchMock = vi.fn<typeof fetch>()

/**
 * A regra de leitura do carrinho (`hasCartSecretAccess` do plugin): o dono
 * logado lê; o convidado só com `?secret=` certo; senão é recusado.
 */
async function answer(input: Parameters<typeof fetch>[0]): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  if (url.pathname === '/api/users/me') {
    return Response.json({ user: shop.loggedIn ? { id: 2, cart: { docs: [CART_ID] } } : null })
  }
  if (url.pathname === `/api/carts/${CART_ID}`) {
    const allowed = shop.loggedIn || url.searchParams.get('secret') === GUEST_SECRET
    return allowed
      ? Response.json(shop.cart)
      : Response.json({ errors: [{ message: 'Forbidden' }] }, { status: 403 })
  }
  // o resto (endereços do cliente logado) não importa aqui
  return Response.json({ docs: [] })
}

const cartReads = () =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((url) => url.pathname === `/api/carts/${CART_ID}`)

const quantityOf = (cart: unknown) => (cart as { items?: Line[] } | undefined)?.items?.[0]?.quantity

/** O provider de verdade, com o carrinho salvo já na tela. */
async function renderCart() {
  const view = renderHook(() => useCart(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <EcommerceProvider>{children}</EcommerceProvider>
    ),
  })
  await waitFor(() => expect(quantityOf(view.result.current.cart)).toBe(1))
  return view
}

beforeEach(() => {
  shop.loggedIn = false
  shop.cart = cartWith(1)
  fetchMock.mockReset()
  fetchMock.mockImplementation(answer)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('localStorage', memoryStorage())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('plugin de e-commerce: `refreshCart()` (patch da loja)', () => {
  test('convidado: relê o carrinho com o segredo e mostra o que mudou no servidor', async () => {
    localStorage.setItem('cart', String(CART_ID))
    localStorage.setItem('cart_secret', GUEST_SECRET)
    const { result } = await renderCart()
    const readsBefore = cartReads().length

    // outra aba mudou a quantidade
    shop.cart = cartWith(2)
    await act(() => result.current.refreshCart())

    const [read] = cartReads().slice(readsBefore)
    expect(read?.searchParams.get('secret')).toBe(GUEST_SECRET)
    expect(quantityOf(result.current.cart)).toBe(2)
  })

  test('cliente logado: relê o carrinho da conta, sem segredo', async () => {
    shop.loggedIn = true
    const { result } = await renderCart()
    const readsBefore = cartReads().length

    shop.cart = cartWith(2)
    await act(() => result.current.refreshCart())

    const [read] = cartReads().slice(readsBefore)
    expect(read).toBeDefined()
    expect(read?.searchParams.has('secret')).toBe(false)
    expect(quantityOf(result.current.cart)).toBe(2)
  })
})
