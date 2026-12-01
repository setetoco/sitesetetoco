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

  test('o script travou: o pagamento nunca espera (nenhum valor na hora), e em 30 s ele sai da página', async () => {
    const hook = mountHook()
    expect(hook.read()).toBeUndefined()
    await advance(29_999)
    expect(scripts()).toHaveLength(1)
    await advance(1)
    expect(scripts()).toHaveLength(0)
    expect(hook.read()).toBeUndefined()
  })

  test('valor que não é texto, ou vazio: nenhum', () => {
    const hook = mountHook()
    for (const value of ['', 42, { id: 'x' }, null]) {
      window.MP_DEVICE_SESSION_ID = value
      expect(hook.read()).toBeUndefined()
    }
  })
})
