import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { loadScript } from '@/components/Checkout/loadScript'

/**
 * O carregador único dos scripts de terceiro (Turnstile, SDK e script de segurança do
 * Mercado Pago): um script que trava (nem `load` nem `error`) não prende a próxima
 * tentativa. Passado o prazo, ele segue o caminho do erro: sai da página e do registro, a
 * promessa rejeita e o próximo pedido baixa de novo.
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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  api = undefined
})

afterEach(() => {
  for (const script of scripts()) script.remove()
  vi.useRealTimers()
})

describe('loadScript — script travado', () => {
  test('30 s sem `load` nem `error`: rejeita e sai da página; o próximo pedido baixa de novo', async () => {
    const first = track(load())
    expect(scripts()).toHaveLength(1)
    await advance(29_999)
    expect(first.state).toBe('pendente')
    expect(scripts()).toHaveLength(1)
    await advance(1)
    expect(first.state).toBe('rejeitou')
    expect(scripts()).toHaveLength(0)

    // "Tentar de novo": outro script, e este carrega
    const second = track(load())
    expect(scripts()).toHaveLength(1)
    api = { ok: true }
    scripts()[0]!.dispatchEvent(new Event('load'))
    await advance(0)
    expect(second.state).toBe('resolveu')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('quem pede enquanto ele carrega recebe a mesma promessa (um script só), e o prazo é um só', async () => {
    const first = load()
    const again = load()
    expect(again).toBe(first)
    expect(scripts()).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(1)
    first.catch(() => undefined)
    await advance(30_000)
  })

  test('carregou no prazo: o prazo é desfeito', async () => {
    const seen = track(load())
    api = { ok: true }
    scripts()[0]!.dispatchEvent(new Event('load'))
    await advance(0)
    expect(seen.state).toBe('resolveu')
    expect(vi.getTimerCount()).toBe(0)
    expect(scripts()).toHaveLength(1)
  })

  test('falhou no prazo: o prazo é desfeito, e ele sai da página', async () => {
    const seen = track(load())
    scripts()[0]!.dispatchEvent(new Event('error'))
    await advance(0)
    expect(seen.state).toBe('rejeitou')
    expect(vi.getTimerCount()).toBe(0)
    expect(scripts()).toHaveLength(0)
  })

  test('vencido, ele chega depois: a resposta atrasada não tira do registro o script do pedido novo', async () => {
    track(load())
    const stale = scripts()[0]!
    await advance(30_000)
    const retry = load()
    const second = track(retry)
    expect(scripts()).toHaveLength(1)
    // o 1º chega atrasado (sem a API): o 2º segue sendo o script de quem pedir
    stale.dispatchEvent(new Event('error'))
    await advance(0)
    expect(load()).toBe(retry)
    expect(scripts()).toHaveLength(1)
    expect(second.state).toBe('pendente')
    api = { ok: true }
    scripts()[0]!.dispatchEvent(new Event('load'))
    await advance(0)
    expect(second.state).toBe('resolveu')
  })
})
