'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { toast } from '@/components/ui/sonner'
import { toCartLines } from '@/lib/cart/lines'
import {
  CART_FULL,
  MAX_STOCK_IDS,
  stockKeyOf,
  totalsByStockKey,
  type StockSnapshot,
} from '@/lib/cart/rules'
import { idOf } from '@/lib/product/stock'
import type { Cart } from '@/payload-types'

import { showItemAdded } from './itemAdded'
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
  /**
   * Recusa antes de pedir ao plugin (o aviso a dar), com o carrinho de quando a
   * ação chega na vez; `null` segue.
   */
  refuse?: (cart: Cart | undefined) => string | null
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
 * A fila única da página: toda ação de todo `useCartActions` espera a vez aqui.
 * O provider do plugin é um só por página e as ações dele leem o id do carrinho
 * do estado: duas ao mesmo tempo criam dois carrinhos, ou uma grava por cima da
 * outra no servidor (item perdido). Uma ação que lança não trava as seguintes.
 * A ação recebe `waited`: havia outra na frente quando ela entrou na fila.
 */
const line = { last: Promise.resolve() as Promise<unknown>, length: 0 }
function inTurn<T>(action: (waited: boolean) => Promise<T>): Promise<T> {
  const waited = line.length > 0
  line.length++
  const turn = line.last.then(() => action(waited))
  line.last = turn
    .catch(() => undefined)
    .then(() => {
      line.length--
    })
  return turn
}

/**
 * O estoque da rota (`GET /carrinho/estoque`), um só para a página: todo
 * `useCartActions` mostra o mesmo (`useSyncExternalStore`). Vale só enquanto o
 * carrinho na tela é mais velho que ele: o carrinho que chega depois (de uma
 * ação que deu certo ou de uma leitura) já traz o estoque atual, e o da rota é
 * descartado (`discard`) junto com a resposta ainda a caminho (`request`: só
 * entra a do último pedido, e só se nada foi descartado depois dele). Sem
 * nenhum componente com o hook na tela ninguém ouve a aba voltar para
 * descartá-lo: ele não fica guardado.
 */
const routeStock = {
  snapshot: undefined as StockSnapshot | undefined,
  request: 0,
  listeners: new Set<() => void>(),
  set(snapshot: StockSnapshot | undefined) {
    routeStock.snapshot = snapshot
    routeStock.listeners.forEach((listener) => listener())
  },
  discard() {
    routeStock.request++
    routeStock.set(undefined)
  },
  subscribe(listener: () => void) {
    routeStock.listeners.add(listener)
    return () => {
      routeStock.listeners.delete(listener)
      if (routeStock.listeners.size === 0) routeStock.discard()
    }
  },
  read: () => routeStock.snapshot,
  /** No HTML do servidor não há carrinho nem estoque buscado. */
  readOnServer: () => undefined,
}

/**
 * Busca o estoque atual dos itens na rota e o guarda em `routeStock`. Sempre no
 * servidor (`no-store`): o `max-age` da rota é para a CDN, e o cache do
 * navegador devolveria o estoque de antes da falha.
 */
async function refreshStock(items: ItemRef[]): Promise<void> {
  const request = ++routeStock.request
  const url = stockUrl(items)
  if (!url) return
  try {
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) return
    const snapshot = (await response.json()) as StockSnapshot
    if (request === routeStock.request) routeStock.set(snapshot)
  } catch {
    // sem rede: a linha fica com o estoque que o carrinho já trazia
  }
}

/**
 * Lê o carrinho de novo do servidor (o `refreshCart()` do plugin, que para o
 * convidado depende do patch da loja: `docs/09-engenharia/dependencias.md`, "Patch") e
 * descarta o estoque da rota: o carrinho lido traz o estoque daquele instante.
 * Ao contrário das ações, o `refreshCart()` lança (sem rede, carrinho que não
 * existe mais): a falha fica aqui, e o carrinho e o estoque da rota ficam como
 * estavam.
 */
async function readAgain(plugin: Seen['plugin']): Promise<void> {
  try {
    await plugin.refreshCart()
    routeStock.discard()
  } catch {
    // nada a mostrar: a tela segue com o carrinho que já tinha
  }
}

/**
 * O `visibilitychange` que já teve a leitura pedida: todo componente com o hook
 * ouve o mesmo evento, e o carrinho é lido uma vez só.
 */
let handledVisibility: Event | undefined

/**
 * Ações do carrinho que avisam quando falham. O provider do plugin engole todo
 * erro (as ações dele nunca lançam), então cada ação confere o resultado pelo
 * próprio carrinho: o de antes da ação contra o de depois que o provider
 * terminou (a promessa do plugin voltou e o React já desenhou o carrinho novo,
 * com `isLoading` em `false`), nunca contra o valor capturado no clique (fica
 * velho). Se não mudou: toast de erro, nada de sucesso, e a linha passa a
 * mostrar a quantidade real e o limite certo: o carrinho é lido de novo
 * (`readAgain`; a falha pode ser o carrinho desta aba velho, mudado em outra) e,
 * ao mesmo tempo, o estoque atual é pedido à rota (`stock`, o `routeStock`).
 * Quando o carrinho lido chega, o limite é o dele (estoque e quantidade do
 * mesmo instante) e o da rota é descartado; o da rota fica só se a leitura do
 * carrinho falhar.
 *
 * O carrinho também é lido de novo quando a aba volta a ficar à vista, antes
 * de o cliente clicar; uma vez por volta, não de tempo em tempo. Um componente
 * só pede a leitura, e o estoque da rota sai de todos.
 *
 * Uma ação por vez na página inteira: cada uma espera a vez numa fila só, de
 * todos os componentes com o hook (`inTurn`), e o plugin ficar livre; então
 * parte do carrinho que a anterior deixou. As leituras do carrinho entram na
 * mesma fila (a da ação que falhou, dentro da vez dela). `pending` enquanto o
 * componente tem ação na fila ou em andamento (ou o plugin está ocupado).
 *
 * O `add` só segue com o carrinho salvo na tela (`ready`) ou com a certeza de
 * que não há nenhum (`empty`); enquanto ele pode estar chegando, espera (a regra
 * e o prazo do `useCartState`; `pending` enquanto isso). Antes disso o plugin não
 * tem o id do carrinho e criaria OUTRO, que a restauração depois sobrescreve
 * (item perdido). Passado o prazo (`error`) o risco continua, porque a resposta
 * ainda pode chegar: o `add` é recusado com o toast de erro, sem pedir nada ao
 * plugin, até o carrinho chegar ou a falta dele se confirmar.
 *
 * `state` é esse mesmo estado do carrinho (`useCartState`): quem desenha o
 * carrinho com o hook lê daqui, sem chamar o `useCartState` outra vez (cada
 * chamada tem a própria espera do carrinho salvo e o próprio prazo).
 *
 * Onde usar: no nível da LISTA (a página do carrinho, a raiz do mini-carrinho),
 * que passa as ações para as linhas. O resultado só é visto por um componente
 * que continua na tela: se o hook ficar na linha, a linha removida leva o hook
 * junto e o `remove` volta `false` (sem "Desfazer"). Componente que sai da tela
 * no meio da ação: a promessa volta `false` e sem toast (ninguém viu o
 * resultado; o pedido ao plugin segue, com o que o componente viu por último).
 * Se sair ainda na espera do `add` (pelo carrinho salvo ou pela vez na fila), o
 * pedido não é feito e o toast de erro avisa.
 */
export function useCartActions({ holdsPurchased = false }: { holdsPurchased?: boolean } = {}) {
  const plugin = useCart()
  const cart = plugin.cart as Cart | undefined
  const { isLoading } = plugin
  const { state } = useCartState(undefined, { holdsPurchased })
  // Ações deste componente na fila ou em andamento.
  const [queued, setQueued] = useState(0)
  const stock = useSyncExternalStore(routeStock.subscribe, routeStock.read, routeStock.readOnServer)
  // Sobe a cada `nextRender`: o desenho que o traz já tem tudo o que o plugin
  // enfileirou antes (o `setCart` e o id do carrinho de uma ação que voltou).
  const [rendered, setRendered] = useState(0)
  const renders = useRef(0)

  // O último desenho: a ação lê daqui, não do clique.
  const latest = useRef<Seen>({ plugin, cart, isLoading, state, rendered })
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
   * O primeiro desenho feito de agora em diante em que `until` vale: é o estado
   * novo, nunca o do clique nem o de antes da ação anterior. `null` se o
   * componente estiver fora da tela ou sair dela antes.
   */
  const nextRender = useCallback((until: (seen: Seen) => boolean) => {
    const render = ++renders.current
    setRendered(render)
    return new Promise<Seen | null>((resolve) => {
      if (!mounted.current) resolve(null)
      else waiting.current = { until: (now) => now.rendered >= render && until(now), resolve }
    })
  }, [])

  const run = useCallback(
    (
      action: () => Promise<void>,
      check: Check,
      { afterRestore = false } = {},
    ): Promise<boolean> => {
      setQueued((count) => count + 1)
      return inTurn(async (waited) => {
        try {
          const fresh = await nextRender(
            (now) => !now.isLoading && !(afterRestore && now.state === 'loading'),
          )
          // Fora da tela não há desenho novo: vale o último que o componente viu.
          const start = fresh ?? latest.current
          // Saiu da tela esperando (o carrinho salvo, ou a vez atrás de outra ação,
          // que pode ter criado o carrinho: o último desenho visto não serve), ou
          // o carrinho salvo não chegou no prazo (`error`): o pedido não é feito, e
          // isso é certo, então avisa.
          const leftWaiting = !fresh && (waited || start.state === 'loading')
          if (afterRestore && (leftWaiting || start.state === 'error')) {
            toast.error(check.failure)
            return false
          }
          const refusal = check.refuse?.(start.cart)
          if (refusal) {
            toast.error(refusal)
            // O estoque visto pode ser velho (o admin repôs): relê como numa falha, e o
            // próximo clique decide com o estoque de agora.
            void refreshStock([...check.items(start.cart), ...(start.cart?.items ?? [])])
            await readAgain(start.plugin)
            return false
          }
          // As ações do plugin não lançam; se um dia lançarem, o carrinho igual já diz que falhou.
          await action().catch(() => undefined)
          // O desenho que vem depois da ação do plugin, com o plugin já livre.
          const after = await nextRender((now) => !now.isLoading)
          if (!after) return false
          const ok = check.succeeded(start.cart, after.cart)
          if (ok) {
            routeStock.discard()
          } else {
            toast.error(check.failure)
            void refreshStock([...check.items(after.cart), ...(after.cart?.items ?? [])])
            await readAgain(after.plugin)
          }
          return ok
        } finally {
          setQueued((count) => count - 1)
        }
      })
    },
    [nextRender],
  )

  // A aba volta a ficar à vista: o carrinho pode ter mudado em outra.
  useEffect(() => {
    const onVisibilityChange = (event: Event) => {
      if (document.visibilityState !== 'visible' || handledVisibility === event) return
      handledVisibility = event
      void inTurn(async () => {
        const fresh = await nextRender((now) => !now.isLoading)
        if (fresh) await readAgain(fresh.plugin)
      })
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [nextRender])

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
          // Todo o estoque já no carrinho (o card da lista não sabe o estoque; o
          // botão da página do produto já bloqueia): o servidor recusaria, e o
          // "Tente de novo" mentiria. Estoque pela regra das linhas (`toCartLines`:
          // o da rota, se veio, senão o populado); item que não está no
          // carrinho segue, e quem decide é o servidor.
          refuse: (cart) => {
            // Produto novo com o carrinho cheio: o servidor recusaria (`guardCartStock`).
            const totals = totalsByStockKey(cart?.items ?? [])
            if (!totals.has(key) && totals.size >= MAX_STOCK_IDS) return CART_FULL
            const line = toCartLines(cart, routeStock.read()).find(
              (row) => row.productId === item.product && row.variantId === item.variant,
            )
            return line &&
              line.status !== 'unreadable' &&
              inCart(cart) + (options.quantity ?? 1) > line.itemStock
              ? 'Todo o estoque já está no carrinho.'
              : null
          },
          items: () => [item],
        },
        { afterRestore: true },
      )
      if (ok && !options.quiet) showItemAdded()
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

  /**
   * Lê de novo o carrinho e o estoque, sem toast (o frete recusou os itens: um saiu de venda ou
   * do estoque, P-1118), na mesma fila das ações, que ficam ocupadas (`pending`) até ela acabar
   * (P-1189). Termina depois do desenho com o carrinho lido: quem espera já vê as linhas de agora
   * (ou as de antes, se a leitura falhou).
   */
  const reread = useCallback(() => {
    setQueued((count) => count + 1)
    return inTurn(async () => {
      try {
        const fresh = await nextRender((now) => !now.isLoading)
        if (!fresh) return
        void refreshStock(fresh.cart?.items ?? [])
        await readAgain(fresh.plugin)
        await nextRender((now) => !now.isLoading)
      } finally {
        setQueued((count) => count - 1)
      }
    })
  }, [nextRender])

  return {
    add,
    increment,
    decrement,
    remove,
    reread,
    pending: queued > 0 || isLoading,
    stock,
    state,
  }
}
