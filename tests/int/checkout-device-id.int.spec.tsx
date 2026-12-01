import { act, cleanup, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useDeviceId } from '@/components/Checkout/useDeviceId'

/**
 * A identificação do aparelho no pagamento (spec do checkout, Servidor 5): o script de
 * segurança oficial do Mercado Pago cria `MP_DEVICE_SESSION_ID` no navegador, e a tela a
 * manda no `deviceId` do `initiate` (o servidor a passa no `X-meli-session-id`). Falhou,
 * travou ou não existe → nenhuma; nunca bloqueia o pagamento. O script real só a cria
 * depois de colher os dados do aparelho (às vezes depois do `load`): o valor é lido na hora
 * de pagar.
 */
const SECURITY_URL = 'https://www.mercadopago.com/v2/security.js'

const scripts = () =>
  Array.from(document.querySelectorAll<HTMLScriptElement>('script')).filter(
    (script) => script.src === SECURITY_URL,
  )

/** O hook de verdade numa tela: `read` é o que a tela chama ao pagar. */
function mountHook() {
  const hook = {} as { read: () => string | undefined }
  function Host() {
    const read = useDeviceId()
    useEffect(() => {
      hook.read = read
    })
    return null
  }
  render(<Host />)
  return hook
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  cleanup()
  for (const script of scripts()) script.remove()
  Reflect.deleteProperty(window, 'MP_DEVICE_SESSION_ID')
  vi.useRealTimers()
})

describe('useDeviceId', () => {
  test('baixa o script de segurança oficial, e o pagamento lê o valor que ele criou', async () => {
    const hook = mountHook()
    expect(scripts()).toHaveLength(1)
    expect(hook.read()).toBeUndefined()
    window.MP_DEVICE_SESSION_ID = 'armor.aparelho-1'
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
    expect(hook.read()).toBe('armor.aparelho-1')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('o valor criado depois do `load` (o script ainda colhendo): o pagamento lê o de agora', async () => {
    const hook = mountHook()
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
    expect(hook.read()).toBeUndefined()
    window.MP_DEVICE_SESSION_ID = 'armor.aparelho-2'
    expect(hook.read()).toBe('armor.aparelho-2')
  })

  test('o script carregou e a identificação ainda não existe: a tag fica, e o painel montado depois não baixa de novo', async () => {
    const first = mountHook()
    const script = scripts()[0]!
    await act(async () => void script.dispatchEvent(new Event('load')))
    expect(first.read()).toBeUndefined()
    expect(scripts()).toEqual([script])
    expect(vi.getTimerCount()).toBe(0)
    // Pix → Cartão: outro painel monta o hook antes de a identificação existir.
    cleanup()
    const second = mountHook()
    expect(scripts()).toEqual([script])
    expect(vi.getTimerCount()).toBe(0)
    window.MP_DEVICE_SESSION_ID = 'armor.aparelho-4'
    expect(second.read()).toBe('armor.aparelho-4')
  })

  test('outro painel montado durante a carga: o mesmo script, nenhuma 2ª baixa', async () => {
    mountHook()
    const script = scripts()[0]!
    mountHook()
    expect(scripts()).toEqual([script])
    await act(async () => void script.dispatchEvent(new Event('load')))
    expect(scripts()).toEqual([script])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('falha de rede: o script sai, e a próxima montagem baixa de novo', async () => {
    mountHook()
    const failed = scripts()[0]!
    await act(async () => void failed.dispatchEvent(new Event('error')))
    expect(scripts()).toHaveLength(0)
    cleanup()
    mountHook()
    expect(scripts()).toHaveLength(1)
    expect(scripts()[0]).not.toBe(failed)
  })

  test('prazo de 30 s vencido: o script fica (uma coleta só), e a próxima montagem não baixa outro; se ele falhar depois, aí sim', async () => {
    mountHook()
    const late = scripts()[0]!
    await advance(30_000)
    expect(scripts()).toEqual([late])
    cleanup()
    mountHook()
    expect(scripts()).toEqual([late])
    expect(vi.getTimerCount()).toBe(0)

    await act(async () => void late.dispatchEvent(new Event('error')))
    expect(scripts()).toHaveLength(0)
    cleanup()
    mountHook()
    expect(scripts()).toHaveLength(1)
    expect(scripts()[0]).not.toBe(late)
  })

  test('com o valor já na página, nada é baixado', () => {
    window.MP_DEVICE_SESSION_ID = 'armor.aparelho-3'
    const hook = mountHook()
    expect(scripts()).toHaveLength(0)
    expect(hook.read()).toBe('armor.aparelho-3')
  })

  test('o script falhou (bloqueador): nenhum valor, e ele sai da página', async () => {
    const hook = mountHook()
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('error')))
    expect(hook.read()).toBeUndefined()
    expect(scripts()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  test('o script atrasou: o pagamento nunca espera (nenhum valor na hora); passados 30 s ele segue na página, e o valor que ele criar depois é lido', async () => {
    const hook = mountHook()
    const late = scripts()[0]!
    expect(hook.read()).toBeUndefined()
    await advance(30_000)
    expect(scripts()).toEqual([late])
    expect(hook.read()).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
    // o script chega, enfim, e colhe: uma coleta só
    window.MP_DEVICE_SESSION_ID = 'armor.aparelho-5'
    await act(async () => void late.dispatchEvent(new Event('load')))
    expect(scripts()).toEqual([late])
    expect(hook.read()).toBe('armor.aparelho-5')
  })

  test('valor que não é texto, ou vazio: nenhum', () => {
    const hook = mountHook()
    for (const value of ['', 42, { id: 'x' }, null]) {
      window.MP_DEVICE_SESSION_ID = value
      expect(hook.read()).toBeUndefined()
    }
  })
})
