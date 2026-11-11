'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '@/components/ui/sonner'
import { MAX_STOCK_IDS, stockKeyOf, totalsByStockKey, type StockSnapshot } from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'
import type { Cart } from '@/payload-types'

type ItemRef = { product?: unknown; variant?: unknown }

const quantityOf = (cart: Cart | undefined, lineId: string): number | undefined =>
  cart?.items?.find((item) => item.id === lineId)?.quantity

const lineOf = (cart: Cart | undefined, lineId: string): ItemRef[] =>
  cart?.items?.filter((item) => item.id === lineId) ?? []

/**
 * `GET /carrinho/estoque` dos itens pedidos, na ordem (o da ação vem primeiro),
 * sem repetir e até o limite da rota; `null` sem nenhum item.
 */
function stockUrl(items: ItemRef[]): string | null {
  const keys = [
    ...new Set(
      items.flatMap((item) => {
        const product = idOf(item.product)
        return product ? [stockKeyOf({ product, variant: idOf(item.variant) })] : []
      }),
    ),
  ].slice(0, MAX_STOCK_IDS)
  if (keys.length === 0) return null
  const idsOf = (prefix: string) =>
    keys.flatMap((key) => (key.startsWith(prefix) ? [key.slice(prefix.length)] : [])).join(',')
  const params = [
    ['produtos', idsOf('products:')],
    ['variacoes', idsOf('variants:')],
  ].filter(([, ids]) => ids)
  return `/carrinho/estoque?${params.map(([name, ids]) => `${name}=${ids}`).join('&')}`
}

type Check = {
  /** A ação deu certo? Compara o carrinho de antes com o de depois. */
  succeeded: (before: Cart | undefined, after: Cart | undefined) => boolean
  failure: string
  /** O item da ação, para o estoque dele vir primeiro. */
  items: (cart: Cart | undefined) => ItemRef[]
}

/** O carrinho do desenho que veio depois da ação. */
type After = { cart: Cart | undefined }

const QUANTITY_FAILURE = 'Não foi possível mudar a quantidade. O estoque pode ter mudado.'

/**
 * Ações do carrinho que avisam quando falham. O provider do plugin engole todo
 * erro (as ações dele nunca lançam), então cada ação confere o resultado pelo
 * próprio carrinho: o de antes da ação contra o de depois que o provider
 * terminou (a promessa do plugin voltou e o React já desenhou o carrinho novo,
 * com `isLoading` em `false`), nunca contra o valor capturado no clique (fica
 * velho). Se não mudou: toast de erro, nada de sucesso, e o estoque atual é
 * buscado (`stock`, para a linha mostrar o limite certo; o `refreshCart()` do
 * plugin não serve para convidado). Uma ação por vez: com uma em andamento (ou
 * o plugin ocupado), a outra é ignorada e volta `false`.
 *
 * Onde usar: no nível da LISTA (a página do carrinho, a raiz do mini-carrinho),
 * que passa as ações para as linhas. O resultado só é visto por um componente
 * que continua na tela: se o hook ficar na linha, a linha removida leva o hook
 * junto e o `remove` volta `false` (sem "Desfazer"). Componente que sai da tela
 * no meio da ação: a promessa volta `false` e sem toast (ninguém viu o
 * resultado; o pedido ao plugin segue).
 */
export function useCartActions() {
  const plugin = useCart()
  const cart = plugin.cart as Cart | undefined
  const { isLoading } = plugin
  const [pending, setPending] = useState(false)
  const [stock, setStock] = useState<StockSnapshot>()

  // O que o último desenho tem (carrinho, `isLoading` e as ações do plugin, que
  // mudam com o id do carrinho): a ação lê daqui, não do clique.
  const latest = useRef({ plugin, cart, isLoading })
  const busy = useRef(false)
  const stockRequest = useRef(0)
  // Espera o desenho que vem depois da ação do plugin: `rendered` sobe depois
  // que a promessa dele volta; o efeito entrega o carrinho desse desenho.
  const [rendered, setRendered] = useState(0)
  const renders = useRef(0)
  const waiting = useRef<{ render: number; resolve: (after: After | null) => void } | null>(null)
  const mounted = useRef(false)

  useEffect(() => {
    latest.current = { plugin, cart, isLoading }
  })

  useEffect(() => {
    const waiter = waiting.current
    if (waiter && rendered >= waiter.render && !isLoading) {
      waiting.current = null
      waiter.resolve({ cart })
    }
  }, [rendered, isLoading, cart])

  // Saiu da tela: não haverá outro desenho; quem espera volta já, sem resultado.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      waiting.current?.resolve(null)
      waiting.current = null
    }
  }, [])

  const settled = useCallback(
    () =>
      new Promise<After | null>((resolve) => {
        if (!mounted.current) return resolve(null)
        const render = ++renders.current
        waiting.current = { render, resolve }
        setRendered(render)
      }),
    [],
  )

  const refreshStock = useCallback(async (items: ItemRef[]) => {
    const request = ++stockRequest.current
    const url = stockUrl(items)
    if (!url) return
    try {
      const response = await fetch(url)
      if (!response.ok) return
      const snapshot = (await response.json()) as StockSnapshot
      if (request === stockRequest.current) setStock(snapshot)
    } catch {
      // sem rede: a linha fica com o estoque que o carrinho já trazia
    }
  }, [])

  const run = useCallback(
    async (action: () => Promise<void>, check: Check): Promise<boolean> => {
      if (busy.current || latest.current.isLoading) return false
      busy.current = true
      setPending(true)
      const before = latest.current.cart
      try {
        // As ações do plugin não lançam; se um dia lançarem, o carrinho igual já diz que falhou.
        await action().catch(() => undefined)
        const after = await settled()
        if (!after) return false
        const ok = check.succeeded(before, after.cart)
        if (ok) {
          stockRequest.current++
          setStock(undefined)
        } else {
          toast.error(check.failure)
          void refreshStock([...check.items(after.cart), ...(after.cart?.items ?? [])])
        }
        return ok
      } finally {
        busy.current = false
        setPending(false)
      }
    },
    [refreshStock, settled],
  )

  const add = useCallback(
    async (
      item: { product: number; variant?: number },
      options: { quantity?: number; quiet?: boolean } = {},
    ) => {
      const key = stockKeyOf(item)
      const inCart = (cart: Cart | undefined) => totalsByStockKey(cart?.items ?? []).get(key) ?? 0
      const ok = await run(
        () =>
          latest.current.plugin.addItem(
            { product: item.product, variant: item.variant },
            options.quantity ?? 1,
          ),
        {
          succeeded: (before, after) => inCart(after) > inCart(before),
          failure: 'Não foi possível adicionar ao carrinho. Tente de novo.',
          items: () => [item],
        },
      )
      if (ok && !options.quiet) toast.success('Item adicionado ao carrinho.')
      return ok
    },
    [run],
  )

  const increment = useCallback(
    (lineId: string) =>
      run(() => latest.current.plugin.incrementItem(lineId), {
        succeeded: (before, after) =>
          (quantityOf(after, lineId) ?? 0) > (quantityOf(before, lineId) ?? Infinity),
        failure: QUANTITY_FAILURE,
        items: (cart) => lineOf(cart, lineId),
      }),
    [run],
  )

  const decrement = useCallback(
    (lineId: string) =>
      run(() => latest.current.plugin.decrementItem(lineId), {
        succeeded: (before, after) =>
          (quantityOf(after, lineId) ?? 0) < (quantityOf(before, lineId) ?? 0),
        failure: QUANTITY_FAILURE,
        items: (cart) => lineOf(cart, lineId),
      }),
    [run],
  )

  const remove = useCallback(
    (lineId: string) =>
      run(() => latest.current.plugin.removeItem(lineId), {
        succeeded: (before, after) =>
          quantityOf(before, lineId) !== undefined && quantityOf(after, lineId) === undefined,
        failure: 'Não foi possível remover o item. Tente de novo.',
        items: (cart) => lineOf(cart, lineId),
      }),
    [run],
  )

  return { add, increment, decrement, remove, pending: pending || isLoading, stock }
}
