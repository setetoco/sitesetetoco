'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '@/components/ui/sonner'
import { MAX_STOCK_IDS, stockKeyOf, totalsByStockKey, type StockSnapshot } from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'
import type { Cart } from '@/payload-types'

import { useCartState } from './useCartState'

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

/** O que um desenho do hook viu (as ações do plugin mudam com o id do carrinho). */
type Seen = {
  plugin: ReturnType<typeof useCart>
  cart: Cart | undefined
  isLoading: boolean
  /**
   * Em que pé o carrinho está (`useCartState`): `loading` = o salvo (no navegador
   * ou na conta) ainda pode estar chegando; `error` = não chegou no prazo.
   */
  state: ReturnType<typeof useCartState>['state']
  rendered: number
}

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
 * O `add` só segue com o carrinho salvo na tela (`ready`) ou com a certeza de
 * que não há nenhum (`empty`); enquanto ele pode estar chegando, espera (a regra
 * e o prazo do `useCartState`; `pending` enquanto isso). Antes disso o plugin não
 * tem o id do carrinho e criaria OUTRO, que a restauração depois sobrescreve
 * (item perdido). Passado o prazo (`error`) o risco continua, porque a resposta
 * ainda pode chegar: o `add` é recusado com o toast de erro, sem pedir nada ao
 * plugin, até o carrinho chegar ou a falta dele se confirmar.
 *
 * Onde usar: no nível da LISTA (a página do carrinho, a raiz do mini-carrinho),
 * que passa as ações para as linhas. O resultado só é visto por um componente
 * que continua na tela: se o hook ficar na linha, a linha removida leva o hook
 * junto e o `remove` volta `false` (sem "Desfazer"). Componente que sai da tela
 * no meio da ação: a promessa volta `false` e sem toast (ninguém viu o
 * resultado; o pedido ao plugin segue). Se sair ainda na espera do `add`, o
 * pedido não é feito e o toast de erro avisa.
 */
export function useCartActions() {
  const plugin = useCart()
  const cart = plugin.cart as Cart | undefined
  const { isLoading } = plugin
  const { state } = useCartState()
  const [pending, setPending] = useState(false)
  const [stock, setStock] = useState<StockSnapshot>()
  // Sobe depois que a promessa do plugin volta: o desenho que o traz já tem o
  // carrinho novo (o `setCart` do plugin foi enfileirado antes).
  const [rendered, setRendered] = useState(0)
  const renders = useRef(0)

  // O último desenho: a ação lê daqui, não do clique.
  const latest = useRef<Seen>({ plugin, cart, isLoading, state, rendered })
  const busy = useRef(false)
  const stockRequest = useRef(0)
  const mounted = useRef(false)
  const waiting = useRef<{
    until: (seen: Seen) => boolean
    resolve: (seen: Seen | null) => void
  } | null>(null)

  useEffect(() => {
    latest.current = { plugin, cart, isLoading, state, rendered }
    const wait = waiting.current
    if (wait?.until(latest.current)) {
      waiting.current = null
      wait.resolve(latest.current)
    }
  })

  // Saiu da tela: não haverá outro desenho; quem espera volta já, sem resultado.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      waiting.current?.resolve(null)
      waiting.current = null
    }
  }, [])

  /**
   * O primeiro desenho em que `until` vale (o último já feito serve); `null` se
   * o componente sair da tela antes.
   */
  const seen = useCallback(
    (until: (seen: Seen) => boolean) =>
      new Promise<Seen | null>((resolve) => {
        if (until(latest.current)) resolve(latest.current)
        else if (!mounted.current) resolve(null)
        else waiting.current = { until, resolve }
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
    async (
      action: () => Promise<void>,
      check: Check,
      { afterRestore = false } = {},
    ): Promise<boolean> => {
      if (busy.current || latest.current.isLoading) return false
      busy.current = true
      setPending(true)
      try {
        if (afterRestore) {
          const restored = await seen((now) => now.state !== 'loading')
          // Saiu da tela na espera, ou o carrinho salvo não chegou no prazo: o
          // pedido não é feito, e isso é certo, então avisa.
          if (!restored || restored.state === 'error') {
            toast.error(check.failure)
            return false
          }
        }
        const before = latest.current.cart
        // As ações do plugin não lançam; se um dia lançarem, o carrinho igual já diz que falhou.
        await action().catch(() => undefined)
        // O desenho que vem depois da ação do plugin, com o plugin já livre.
        const render = ++renders.current
        setRendered(render)
        const after = await seen((now) => now.rendered >= render && !now.isLoading)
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
    [refreshStock, seen],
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
        { afterRestore: true },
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
