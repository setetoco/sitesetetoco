import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { vi } from 'vitest'

import type { Cart } from '@/payload-types'

/**
 * Provider falso do plugin de e-commerce, para os testes de componente do
 * carrinho (no dev o StrictMode faz o plugin apagar o carrinho de convidado ao
 * montar: nada de recarregar a página de verdade). Segue a ordem do real
 * (`isLoading` no começo, `setCart` só se o pedido deu certo, `isLoading` falso
 * no fim; sem carrinho as ações de linha saem cedo; o `refreshCart` lê o
 * carrinho de novo sem `isLoading` e LANÇA se o pedido falha). Quem responde é o
 * `server(ação, ...args)` de cada teste; como no plugin, o "Desfazer" volta como
 * linha nova, com id novo, no fim.
 *
 * Uso: `vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
 * useCart: (await import('../helpers/fakeEcommerce')).useFakeCart }))`.
 */
export type CartItem = NonNullable<Cart['items']>[number]

export const server = vi.fn<(action: string, ...args: unknown[]) => Promise<Cart>>()

const PluginContext = createContext<unknown>(null)

export function useFakeCart() {
  return use(PluginContext)
}

export function FakeEcommerceProvider({
  initial,
  children,
}: {
  initial?: Cart
  children: ReactNode
}) {
  const [cart, setCart] = useState<Cart | undefined>(initial)
  const [cartID, setCartID] = useState(initial?.id)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (initial || localStorage.getItem('cart') === null) return
    server('restore').then(
      (saved) => {
        setCart(saved)
        setCartID(saved.id)
      },
      () => undefined,
    )
  }, [initial])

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
    refreshCart: async () => {
      if (cartID) setCart(await server('refresh'))
    },
    // o do plugin: esquece o carrinho no provider (e as chaves), sem ir ao servidor
    clearSession: () => {
      setCart(undefined)
      setCartID(undefined)
    },
  }
  return <PluginContext value={value}>{children}</PluginContext>
}

/** Produto à venda (publicado, com preço ligado de R$ 24,90 e 10 no estoque), como o carrinho o popula. */
export const product = (id: number, title: string) => ({
  id,
  title,
  slug: title.toLowerCase().replace(/\s+/g, '-'),
  _status: 'published',
  deletedAt: null,
  priceInBRLEnabled: true,
  priceInBRL: 2490,
  enableVariants: false,
  inventory: 10,
  categories: [{ id: 40, title: 'Velas', slug: 'velas' }],
  gallery: [],
})

/**
 * Quantos `useCartActions` estão montados agora (Ruling 28: um por lista, nunca
 * um por cartão; cada um tem a própria espera do carrinho salvo e o próprio prazo).
 * Uso: `vi.mock('@/components/Cart/useCartActions', async (importOriginal) =>
 * (await import('../helpers/fakeEcommerce')).countedCartActions(await importOriginal()))`.
 */
export const cartActionsMounted = { count: 0 }

export function countedCartActions(actual: typeof import('@/components/Cart/useCartActions')) {
  function useCountedCartActions() {
    useEffect(() => {
      cartActionsMounted.count++
      return () => {
        cartActionsMounted.count--
      }
    }, [])
    return actual.useCartActions()
  }
  return { ...actual, useCartActions: useCountedCartActions }
}

export const cartWith = (...items: CartItem[]): Cart => ({
  id: 1,
  items,
  updatedAt: '2026-11-11T00:00:00.000Z',
  createdAt: '2026-11-11T00:00:00.000Z',
})
