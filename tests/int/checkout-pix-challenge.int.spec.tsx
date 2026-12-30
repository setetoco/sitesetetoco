import { act, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  button,
  choosePix,
  click,
  CREATED,
  initiate,
  panel,
  renderStep,
  settle,
  setupPixPanel,
} from '../helpers/pixPanel'

/**
 * T1: o painel do Pix com o desafio do anti-robô à vista, pelo `useTurnstile` de verdade e o
 * script da Cloudflare falso (os outros testes do painel trocam o anti-robô por um de mentira,
 * que nunca pede o clique). A largura do desafio e a rolagem lateral em 320 px ficam para o e2e.
 */

vi.mock('@/components/Checkout/useCheckoutGuard', async () => ({
  useCheckoutGuard: (await import('../helpers/pixPanelFakes')).useFakeCheckoutGuard,
}))
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/pixPanelFakes')).useFakeCart,
}))
vi.mock('next/navigation', async () => ({
  useRouter: (await import('../helpers/pixPanelFakes')).useFakeRouter,
}))
vi.mock('@/providers/Auth', async () => ({
  useAuth: (await import('../helpers/pixPanelFakes')).useFakeAuth,
}))
vi.mock('@/components/Checkout/useDeviceId', async () => ({
  useDeviceId: (await import('../helpers/pixPanelFakes')).useFakeDeviceId,
}))

setupPixPanel()

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
type Options = {
  callback: (token: string) => void
  'before-interactive-callback'?: () => void
  'after-interactive-callback'?: () => void
}

const scripts = () =>
  Array.from(document.querySelectorAll<HTMLScriptElement>('script')).filter(
    (script) => script.src === SCRIPT,
  )

/** A Cloudflare falsa: cada widget é um botão "desafio" no lugar dele, e nada responde sozinho. */
function fakeCloudflare() {
  const widgets = new Map<string, { options: Options; frame: HTMLElement }>()
  const api = {
    render: vi.fn((place: HTMLElement, options: Options) => {
      const id = `w${widgets.size + 1}`
      const frame = document.createElement('button')
      frame.textContent = 'desafio'
      place.append(frame)
      widgets.set(id, { options, frame })
      return id
    }),
    execute: vi.fn(),
    remove: vi.fn((id: string) => void widgets.get(id)?.frame.remove()),
  }
  Object.assign(window, { turnstile: api })
  return { api, last: () => [...widgets.values()].at(-1)! }
}

afterEach(() => {
  for (const script of scripts()) script.remove()
  Reflect.deleteProperty(window, 'turnstile')
})

describe('PixPanel — o desafio do anti-robô à vista (T1)', () => {
  test('o desafio aparece no painel, o "Gerar código Pix" fica bloqueado sem "Enviando…"; resolvido, o código, com o foco no "Copiar código"', async () => {
    initiate.mockResolvedValue({ status: 200, body: CREATED })
    const cloudflare = fakeCloudflare()
    await renderStep()
    await choosePix()
    for (const script of scripts())
      await act(async () => void script.dispatchEvent(new Event('load')))
    await click(button('Gerar código Pix'))
    await settle()
    const widget = cloudflare.last()
    await act(async () => widget.options['before-interactive-callback']!())

    const challenge = within(panel()).getByRole('button', { name: 'desafio' })
    const generate = button('Gerar código Pix')
    expect(generate.getAttribute('aria-disabled')).toBe('true')
    expect(generate.textContent).not.toContain('Enviando…')
    expect(initiate).not.toHaveBeenCalled()
    challenge.focus()

    await act(async () => {
      widget.options['after-interactive-callback']?.()
      widget.options.callback('cf-token')
    })
    await settle()
    expect(initiate).toHaveBeenCalledTimes(1)
    expect(initiate.mock.calls[0]![0].turnstileToken).toBe('cf-token')
    expect(cloudflare.api.remove).toHaveBeenCalled()
    expect(within(panel()).queryByRole('button', { name: 'desafio' })).toBeNull()
    // o foco nunca cai no `body` quando o desafio sai: vai ao código gerado
    expect(document.activeElement).toBe(button('Copiar código'))
  })
})
