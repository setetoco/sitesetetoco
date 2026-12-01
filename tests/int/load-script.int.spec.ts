import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { loadScript } from '@/components/Checkout/loadScript'

/**
 * O carregador único dos scripts de terceiro (Turnstile, SDK e script de segurança do
 * Mercado Pago): um script nunca roda duas vezes na página. O prazo de 30 s é só de quem
 * espera: a promessa dele rejeita, e a tag fica (tirá-la não cancela o download: o script
 * atrasado rodaria do mesmo jeito, e um 2º download rodaria outra vez). Só o `error`, ou o
 * `load` sem a API, tira a tag e libera um novo download.
 */
const URL = 'https://terceiro.example/api.js'

type Api = { ok: true }
let api: Api | undefined

const scripts = () =>
  Array.from(document.querySelectorAll<HTMLScriptElement>('script')).filter(
    (script) => script.src === URL,
  )
const load = () => loadScript(URL, () => api)
/** Como acabou a promessa, sem esperar por ela. */
function track(promise: Promise<Api>) {
  const seen: { state: 'pendente' | 'resolveu' | 'rejeitou' } = { state: 'pendente' }
  promise.then(
    () => (seen.state = 'resolveu'),
    () => (seen.state = 'rejeitou'),
  )
  return seen
}
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** O script responde: `load` (com ou sem a API na página) ou `error`. */
async function answer(script: HTMLScriptElement, event: 'load' | 'error') {
  script.dispatchEvent(new Event(event))
  await advance(0)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  api = undefined
})

afterEach(() => {
  for (const script of scripts()) script.remove()
  vi.useRealTimers()
})

describe('loadScript — no prazo', () => {
  test('carregou: resolve com a API, o prazo é desfeito e a tag fica', async () => {
    const seen = track(load())
    const [tag] = scripts()
    api = { ok: true }
    await answer(tag!, 'load')
    expect(seen.state).toBe('resolveu')
    expect(vi.getTimerCount()).toBe(0)
    expect(scripts()).toEqual([tag])
  })

  test.each(['error', 'load'] as const)(
    '`%s` sem a API: rejeita, o prazo é desfeito, a tag sai e o próximo pedido baixa de novo',
    async (event) => {
      const seen = track(load())
      const [failed] = scripts()
      await answer(failed!, event)
      expect(seen.state).toBe('rejeitou')
      expect(vi.getTimerCount()).toBe(0)
      expect(scripts()).toHaveLength(0)

      const retry = track(load())
      expect(scripts()).toHaveLength(1)
      expect(scripts()[0]).not.toBe(failed)
      api = { ok: true }
      await answer(scripts()[0]!, 'load')
      expect(retry.state).toBe('resolveu')
    },
  )

  test('pedidos durante a carga: uma tag só, e todos resolvem com a API dela', async () => {
    const first = track(load())
    const second = track(load())
    expect(scripts()).toHaveLength(1)
    api = { ok: true }
    await answer(scripts()[0]!, 'load')
    expect([first.state, second.state]).toEqual(['resolveu', 'resolveu'])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('loadScript — script atrasado (o prazo é só de quem espera)', () => {
  test('30 s sem `load` nem `error`: a promessa rejeita e a tag fica', async () => {
    const first = track(load())
    const [tag] = scripts()
    await advance(29_999)
    expect(first.state).toBe('pendente')
    await advance(1)
    expect(first.state).toBe('rejeitou')
    expect(scripts()).toEqual([tag])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('novo pedido com a tag pendente: nenhuma tag nova; espera a mesma, com um prazo novo', async () => {
    track(load())
    const [tag] = scripts()
    await advance(30_000)

    const second = track(load())
    expect(scripts()).toEqual([tag])
    await advance(29_999)
    expect(second.state).toBe('pendente')
    await advance(1)
    expect(second.state).toBe('rejeitou')
    expect(scripts()).toEqual([tag])

    // e a tag, enfim, carrega: quem esperava por ela recebe a API
    const third = track(load())
    expect(scripts()).toEqual([tag])
    api = { ok: true }
    await answer(tag!, 'load')
    expect(third.state).toBe('resolveu')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('cada pedido tem o próprio prazo: o de quem pediu depois vence depois', async () => {
    const first = track(load())
    await advance(10_000)
    const second = track(load())
    expect(scripts()).toHaveLength(1)
    await advance(20_000)
    expect([first.state, second.state]).toEqual(['rejeitou', 'pendente'])
    await advance(9_999)
    expect(second.state).toBe('pendente')
    await advance(1)
    expect(second.state).toBe('rejeitou')
    expect(scripts()).toHaveLength(1)
  })

  test('a tag atrasada carrega depois do prazo: o pedido seguinte resolve com a API, sem baixar', async () => {
    const first = track(load())
    const [tag] = scripts()
    await advance(30_000)
    api = { ok: true }
    await answer(tag!, 'load')
    // quem desistiu no prazo segue sem resposta
    expect(first.state).toBe('rejeitou')
    expect(scripts()).toEqual([tag])

    await expect(load()).resolves.toBe(api)
    expect(scripts()).toEqual([tag])
    expect(vi.getTimerCount()).toBe(0)
  })

  test.each(['error', 'load'] as const)(
    'a tag atrasada responde `%s` sem a API depois do prazo: a tag sai, e o próximo pedido baixa de novo',
    async (event) => {
      track(load())
      const [late] = scripts()
      await advance(30_000)
      await answer(late!, event)
      expect(scripts()).toHaveLength(0)

      const retry = track(load())
      expect(scripts()).toHaveLength(1)
      expect(scripts()[0]).not.toBe(late)
      api = { ok: true }
      await answer(scripts()[0]!, 'load')
      expect(retry.state).toBe('resolveu')
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  test('tag tirada da página por outro código: o pedido novo baixa outra, e a resposta da antiga não a tira do registro', async () => {
    track(load())
    const [removed] = scripts()
    removed!.remove()
    const second = track(load())
    const [fresh] = scripts()
    expect(fresh).not.toBe(removed)

    await answer(removed!, 'error')
    track(load())
    expect(scripts()).toEqual([fresh])
    api = { ok: true }
    await answer(fresh!, 'load')
    expect(second.state).toBe('resolveu')
    expect(vi.getTimerCount()).toBe(0)
  })
})
