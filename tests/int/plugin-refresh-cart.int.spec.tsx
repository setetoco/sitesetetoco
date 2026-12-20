import { EcommerceProvider, useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { removeCartKeys } from '@/components/Cart/purchasedCart'
import { Providers } from '@/providers'

import { memoryStorage } from '../helpers/memoryStorage'

// O endereço da página, para o vigia do carrinho comprado que o `Providers` monta.
vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

/**
 * Trava o patch do plugin (`patches/@payloadcms__plugin-ecommerce@3.92.1.patch`,
 * ver `docs/09-engenharia/dependencias.md`): no 3.92.1 o `refreshCart()` do provider busca o carrinho
 * SEM o segredo do convidado (todas as outras leituras mandam `secret`), o
 * servidor recusa e ele lança. A loja depende dele para reler o carrinho que
 * mudou em outra aba (`useCartActions`).
 *
 * É o provider DE VERDADE do plugin instalado, com o `fetch` no lugar do
 * servidor: se o patch se perder (troca de versão do plugin), este arquivo
 * falha. Se o plugin corrigir isso sozinho, o patch sai e este arquivo fica.
 *
 * No fim, o que a loja pede a esse provider em cada leitura do carrinho (`cartFetchQuery`,
 * pelo `Providers` de verdade): o `purchasedAt` junto com as linhas. E quem age com ele: o
 * vigia do carrinho comprado (`PurchasedCartWatch`), montado uma vez no `Providers`.
 */
const CART_ID = 7
const GUEST_SECRET = 'segredo-do-convidado'

type Line = { id: string; product: number; quantity: number }
const cartWith = (quantity: number): { id: number; items: Line[]; purchasedAt?: string } => ({
  id: CART_ID,
  items: [{ id: 'linha-vela', product: 3, quantity }],
})

/** O servidor: quem está logado (dono do carrinho) e o carrinho de agora. */
const shop = { loggedIn: false, cart: cartWith(1) }
const fetchMock = vi.fn<typeof fetch>()

/**
 * A regra de leitura do carrinho (`hasCartSecretAccess` do plugin, com o cabeçalho que a loja
 * copia para o contexto, `cartSecretFromHeader`): o dono logado lê; o convidado só com o
 * cabeçalho `X-Cart-Secret` certo; senão é recusado. O segredo na URL não vale aqui: ele
 * ficaria no log da hospedagem (decisão do dono, 07/12/2026).
 */
async function answer(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): Promise<Response> {
  const url = new URL(String(input), 'http://localhost')
  if (url.pathname === '/api/users/me') {
    return Response.json({ user: shop.loggedIn ? { id: 2, cart: { docs: [CART_ID] } } : null })
  }
  // o convidado sem carrinho: o 1º item cria um, com o segredo dele
  if (url.pathname === '/api/carts' && init?.method === 'POST') {
    return Response.json({ doc: { ...shop.cart, secret: GUEST_SECRET } })
  }
  if (url.pathname === `/api/carts/${CART_ID}`) {
    const allowed =
      shop.loggedIn || new Headers(init?.headers).get('X-Cart-Secret') === GUEST_SECRET
    return allowed
      ? Response.json(shop.cart)
      : Response.json({ errors: [{ message: 'Forbidden' }] }, { status: 403 })
  }
  // o resto (endereços do cliente logado) não importa aqui
  return Response.json({ docs: [] })
}

const cartReads = () =>
  fetchMock.mock.calls
    .map(([input, init]) =>
      Object.assign(new URL(String(input), 'http://localhost'), {
        secretHeader: new Headers(init?.headers).get('X-Cart-Secret'),
      }),
    )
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
    // o segredo vai no cabeçalho, nunca na URL (nenhuma leitura do carrinho o leva na URL)
    expect(read?.secretHeader).toBe(GUEST_SECRET)
    expect(cartReads().every((url) => !url.href.includes(GUEST_SECRET))).toBe(true)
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
    expect(read?.secretHeader).toBeNull()
    expect(quantityOf(result.current.cart)).toBe(2)
  })
})

/**
 * O provider do plugin só pede `items` e `subtotal` (`select`); o que a loja pede a mais
 * (`cartFetchQuery`, `src/lib/cart/lines.ts`) é juntado ao pedido dele. Sem o `purchasedAt`
 * o navegador nunca sabe que o carrinho já foi comprado (o GRAVE da revisão da rodada 11D:
 * o carrinho comprado ficava preso no navegador).
 */
describe('plugin de e-commerce: o pedido do carrinho da loja (`cartFetchQuery`)', () => {
  const PURCHASED_AT = '2026-12-01T14:59:00.000Z'

  test('a leitura do carrinho salvo e a releitura pedem `purchasedAt` com as linhas; o carrinho comprado chega marcado, e o vigia da loja (no `Providers`) o tira do navegador', async () => {
    const replace = vi.fn<(url: string) => void>()
    vi.stubGlobal('location', { replace, pathname: '/', search: '' })
    vi.stubGlobal('sessionStorage', memoryStorage())
    localStorage.setItem('cart', String(CART_ID))
    localStorage.setItem('cart_secret', GUEST_SECRET)
    shop.cart = { ...cartWith(1), purchasedAt: PURCHASED_AT }
    const { result } = renderHook(() => useCart(), {
      wrapper: ({ children }: { children: ReactNode }) => <Providers>{children}</Providers>,
    })
    const purchasedAt = () =>
      (result.current.cart as { purchasedAt?: string } | undefined)?.purchasedAt
    await waitFor(() => expect(purchasedAt()).toBe(PURCHASED_AT))
    await act(() => result.current.refreshCart())

    const selected = cartReads().map((url) =>
      ['items', 'subtotal', 'purchasedAt'].map((field) => url.searchParams.get(`select[${field}]`)),
    )
    expect(selected).toEqual([
      ['true', 'true', 'true'],
      ['true', 'true', 'true'],
    ])

    // O vigia único, pelo `Providers`: a mesma página numa carga nova. O provider de verdade
    // regrava as chaves quando o carrinho chega; elas saem quando a página sai.
    expect(replace).toHaveBeenCalledExactlyOnceWith('/')
    window.dispatchEvent(new Event('pagehide'))
    expect([localStorage.getItem('cart'), localStorage.getItem('cart_secret')]).toEqual([
      null,
      null,
    ])
  })
})

/**
 * G11b: a loja lê e apaga o carrinho do navegador pelas chaves `cart` e `cart_secret`
 * (`purchasedCart.ts`, `usePaymentAttempt.ts`), que são as do provider do plugin com a configuração
 * da loja (`Providers`, a chave padrão). Se o plugin ou a configuração mudarem o nome, o segredo
 * do convidado ficaria numa chave que a loja não vê.
 */
describe('plugin de e-commerce: as chaves do carrinho no navegador', () => {
  test('o carrinho que o convidado cria fica nas chaves `cart` e `cart_secret`, e a saída da loja as apaga', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    const { result } = renderHook(() => useCart(), {
      wrapper: ({ children }: { children: ReactNode }) => <Providers>{children}</Providers>,
    })
    await act(() => result.current.addItem({ product: 3 }, 1))
    await waitFor(() => expect(localStorage.getItem('cart_secret')).toBe(GUEST_SECRET))
    expect(localStorage.getItem('cart')).toBe(String(CART_ID))

    removeCartKeys(CART_ID)
    expect([localStorage.getItem('cart'), localStorage.getItem('cart_secret')]).toEqual([
      null,
      null,
    ])
  })
})

// O provider instalado (com o patch da loja) não monta o segredo em nenhuma URL: a leitura do
// carrinho e a transferência do carrinho no login (que a loja ainda não usa) o mandam no
// cabeçalho `X-Cart-Secret` (decisão do dono, 07/12/2026: segredo fora de URL e de log).
describe('plugin de e-commerce: o segredo do carrinho nunca vai na URL (patch da loja)', () => {
  test('o provider instalado não põe `secret` em URL nem em query string', async () => {
    const { readFile } = await import('node:fs/promises')
    const { createRequire } = await import('node:module')
    const require = createRequire(import.meta.url)
    const entry = require.resolve('@payloadcms/plugin-ecommerce/client/react')
    // dist/exports/client/react.js → dist/react/provider/index.js
    const provider = await readFile(
      entry.replace(/exports\/client\/react\.js$/, 'react/provider/index.js'),
      'utf8',
    )
    expect(provider).not.toMatch(/\?secret=/)
    expect(provider).not.toMatch(/secret:\s*options\.secret/)
    expect(provider).toMatch(/'X-Cart-Secret'/)
  })
})
