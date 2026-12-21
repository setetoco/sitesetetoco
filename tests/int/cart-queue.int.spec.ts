// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { CART_QUEUE_MAX, queuedCarts, takeCartTurn } from '@/collections/Carts/cartQueue'

/**
 * A fila das edições de item de cada carrinho (`cartQueue.ts`, P-1728): uma por vez, na ordem;
 * cheia ou com a espera vencida, recusa sem travar as outras; some quando esvazia.
 */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let n = 0
const key = () => `fila-${Date.now()}-${++n}`

describe('fila das edições do carrinho', () => {
  test('uma por vez, na ordem de chegada; a fila some no fim', async () => {
    const k = key()
    const log: string[] = []
    const edit = async (name: string) => {
      const release = await takeCartTurn(k)
      expect(release).not.toBeNull()
      log.push(`começa ${name}`)
      await sleep(10)
      log.push(`termina ${name}`)
      release!()
    }
    await Promise.all([edit('a'), edit('b'), edit('c')])
    expect(log).toEqual(['começa a', 'termina a', 'começa b', 'termina b', 'começa c', 'termina c'])
    await sleep(0)
    expect(queuedCarts()).toBe(0)
  })

  test('carrinhos diferentes não esperam um pelo outro', async () => {
    const first = await takeCartTurn(key())
    const other = await Promise.race([takeCartTurn(key()), sleep(100).then(() => 'esperou')])
    expect(other).toBeTypeOf('function')
    first!()
    ;(other as () => void)()
  })

  test(`fila cheia (${CART_QUEUE_MAX}) → a seguinte é recusada na hora`, async () => {
    const k = key()
    const first = await takeCartTurn(k)
    const waiting = Array.from({ length: CART_QUEUE_MAX - 1 }, () => takeCartTurn(k, 5_000))
    expect(await takeCartTurn(k, 5_000)).toBeNull()
    first!()
    for (const turn of waiting) (await turn)!()
    await sleep(0)
    expect(queuedCarts()).toBe(0)
  })

  test('a espera vence → recusa; a de trás ainda pega a vez quando a da frente termina', async () => {
    const k = key()
    const first = await takeCartTurn(k)
    const late = takeCartTurn(k, 30)
    const next = takeCartTurn(k, 5_000)
    expect(await late).toBeNull()
    let got = false
    void next.then(() => (got = true))
    await sleep(20)
    expect(got).toBe(false)
    first!()
    const release = await next
    expect(release).toBeTypeOf('function')
    release!()
    await sleep(0)
    expect(queuedCarts()).toBe(0)
  })
})
