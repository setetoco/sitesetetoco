import { act, cleanup, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'

import { TURNSTILE_TEST_SITE_KEY } from '@/lib/turnstile'

import { setupPixPanel } from '../helpers/pixPanel'
import type { TurnstileResult } from '../helpers/pixPanelFakes'

/**
 * O `useTurnstile` de verdade, com o script da Cloudflare falso (o painel do Pix usa o falso).
 * O preparo comum (o relógio falso, o `fetch` falso, os falsos da tela e o `beforeEach`) está
 * em `tests/helpers/pixPanel.tsx`.
 */

/**
 * O relógio do processo fora de São Paulo: o "Vale até" tem de sair no fuso da loja
 * qualquer que seja o do aparelho (antes dos imports, que criam os formatadores).
 */
const machineTz = vi.hoisted(() => {
  const before = process.env.TZ
  process.env.TZ = 'UTC'
  return before
})
afterAll(() => {
  if (machineTz === undefined) delete process.env.TZ
  else process.env.TZ = machineTz
})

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
vi.mock('@/components/Checkout/useTurnstile', async () => ({
  useTurnstile: (await import('../helpers/pixPanelFakes')).useFakeTurnstile,
}))
vi.mock('@/components/Checkout/useDeviceId', async () => ({
  useDeviceId: (await import('../helpers/pixPanelFakes')).useFakeDeviceId,
}))

setupPixPanel()

describe('useTurnstile (o de verdade, com o script da Cloudflare falso)', () => {
  const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  type Options = {
    sitekey: string
    action: string
    execution?: string
    size?: string
    callback: (token: string) => void
    'before-interactive-callback'?: () => void
    'after-interactive-callback'?: () => void
    'timeout-callback'?: () => void
  }

  /** A API `window.turnstile` falsa: cada `execute` devolve um token novo. */
  function fakeApi() {
    let issued = 0
    const widgets = new Map<string, Options>()
    const api = {
      render: vi.fn((_container: HTMLElement, options: Options) => {
        const id = `w${widgets.size + 1}`
        widgets.set(id, options)
        return id
      }),
      execute: vi.fn((id: string) => {
        const options = widgets.get(id)!
        queueMicrotask(() => options.callback(`cf-token-${++issued}`))
      }),
      remove: vi.fn((id: string) => void widgets.delete(id)),
    }
    return api
  }

  const scripts = () =>
    Array.from(document.querySelectorAll<HTMLScriptElement>('script')).filter(
      (script) => script.src === SCRIPT,
    )

  /** `sidePadding`: a margem de dentro (px, cada lado) de quem contém o lugar do widget. */
  async function mountHook(sidePadding = 0) {
    const { useTurnstile } = await vi.importActual<
      typeof import('@/components/Checkout/useTurnstile')
    >('@/components/Checkout/useTurnstile')
    type Seen = Pick<ReturnType<typeof useTurnstile>, 'getToken' | 'interactive'>
    const hook = {} as { current: Seen }
    function Host({ onRender }: { onRender: (seen: Seen) => void }) {
      const { getToken, container, interactive } = useTurnstile(
        TURNSTILE_TEST_SITE_KEY,
        'pagamento',
      )
      useEffect(() => onRender({ getToken, interactive }))
      return (
        <div style={{ paddingLeft: sidePadding, paddingRight: sidePadding }}>
          <div ref={container} />
        </div>
      )
    }
    const view = render(
      <Host
        onRender={(seen) => {
          hook.current = seen
        }}
      />,
    )
    return Object.assign(hook, { unmount: view.unmount })
  }

  afterEach(() => {
    for (const script of scripts()) script.remove()
    Reflect.deleteProperty(window, 'turnstile')
  })

  // O "Pagar" que esperou o "Gerar código Pix" (um pagamento por vez) pede o token depois:
  // com o painel do Cartão já fora da tela, nada foi enviado e não há o que dizer.
  test('pedida depois de o painel sair da tela: acaba na hora, sem token (`left`) e sem widget', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
    const { getToken } = hook.current
    act(() => hook.unmount())

    let result: TurnstileResult | undefined
    await act(async () => {
      result = await getToken()
    })
    expect(result).toEqual({ token: null, reason: 'left' })
    expect(api.render).not.toHaveBeenCalled()
  })

  test('token novo por tentativa, com a chave pública, no modo de execução sob pedido', async () => {
    const hook = await mountHook()
    expect(scripts()).toHaveLength(1)
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let first: TurnstileResult | undefined
    let second: TurnstileResult | undefined
    await act(async () => {
      first = await hook.current.getToken()
      second = await hook.current.getToken()
    })
    expect([first, second]).toEqual([{ token: 'cf-token-1' }, { token: 'cf-token-2' }])
    expect(api.render).toHaveBeenCalledTimes(2)
    for (const [, options] of api.render.mock.calls) {
      // A `action` do formulário: o servidor confere que o passe é deste (P-1721).
      expect(options).toMatchObject({
        sitekey: TURNSTILE_TEST_SITE_KEY,
        action: 'pagamento',
        execution: 'execute',
      })
    }
    // cada widget sai depois de dar o token (o da Cloudflare vale uma vez só)
    expect(api.remove).toHaveBeenCalledTimes(2)
    // e o prazo de cada tentativa sai junto: nenhum temporizador fica para trás
    expect(vi.getTimerCount()).toBe(0)
  })

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  // O desafio normal da Cloudflare tem 300 px de largura; o compacto, 150. Num celular de 320 px
  // o cartão do formulário tem menos de 300, e o normal estouraria para o lado.
  test.each([
    [250, 0, 'compact'],
    [299, 0, 'compact'],
    [300, 0, 'normal'],
    [640, 0, 'normal'],
    // a margem de dentro não é lugar: 320 com 16 de cada lado dão 288
    [320, 16, 'compact'],
    [332, 16, 'normal'],
    // sem medida (o lugar ainda sem desenho): o tamanho padrão
    [0, 0, 'normal'],
  ])(
    'quem contém o lugar com %i px e %i de margem de cada lado: o desafio %s',
    async (room, padding, size) => {
      const width = vi
        .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.tagName === 'DIV' ? room : 0
        })
      try {
        const hook = await mountHook(padding)
        const api = fakeApi()
        Object.assign(window, { turnstile: api })
        await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
        await act(async () => void (await hook.current.getToken()))
        expect(api.render.mock.calls[0]![1].size).toBe(size)
      } finally {
        width.mockRestore()
      }
    },
  )

  test('desafio sem resposta da Cloudflare: em 30 s a tentativa acaba sem token (`failed`) e o widget sai', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => undefined)
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(29_999)
    expect(api.execute).toHaveBeenCalledTimes(1)
    expect(token).toBeUndefined()
    expect(api.remove).not.toHaveBeenCalled()
    await advance(1)
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(api.remove.mock.calls).toEqual([['w1']])
  })

  // G11b: a tentativa que acabou no prazo fica acabada (o `settled`). O começo e o fim da
  // interação e o token que a Cloudflare mandar depois não ligam o aviso da interação, não armam
  // prazo nem tiram o widget de novo.
  test('a interação e o token que chegam depois do prazo de 30 s não mudam nada', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => undefined)
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(30_000)
    expect(token).toEqual({ token: null, reason: 'failed' })
    const options = api.render.mock.calls[0]![1]
    await act(async () => {
      options['before-interactive-callback']!()
      options['after-interactive-callback']!()
      options.callback('cf-token-tardio')
    })
    await advance(0)
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(hook.current.interactive).toBe(false)
    expect(api.remove.mock.calls).toEqual([['w1']])
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('desafio com interação (a Cloudflare pede um clique ao cliente)', () => {
    /** A tentativa parada no desafio: `options` são as que a loja deu ao widget. */
    async function challenged() {
      const hook = await mountHook()
      const api = fakeApi()
      api.execute.mockImplementation(() => undefined)
      Object.assign(window, { turnstile: api })
      await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
      const seen: { token?: TurnstileResult } = {}
      void hook.current.getToken().then((value) => (seen.token = value))
      await advance(10_000)
      const options = api.render.mock.calls[0]![1]
      return { api, seen, options, hook }
    }

    test('enquanto o cliente resolve, o prazo de 30 s não corre; resolvido, o token', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      expect(seen.token).toBeUndefined()
      expect(api.remove).not.toHaveBeenCalled()
      await act(async () => {
        options['after-interactive-callback']!()
        options.callback('cf-token-resolvido')
      })
      expect(seen.token).toEqual({ token: 'cf-token-resolvido' })
      expect(vi.getTimerCount()).toBe(0)
    })

    // A tela avisa a cliente enquanto a Cloudflare pede o clique (`TurnstileSlot`, D-0058).
    test('`interactive` liga quando a Cloudflare pede o clique e desliga quando ele acaba', async () => {
      const { options, hook } = await challenged()
      expect(hook.current.interactive).toBe(false)
      await act(async () => options['before-interactive-callback']!())
      expect(hook.current.interactive).toBe(true)
      await act(async () => options['after-interactive-callback']!())
      expect(hook.current.interactive).toBe(false)
      await act(async () => options['before-interactive-callback']!())
      await act(async () => options.callback('cf-token-resolvido'))
      expect(hook.current.interactive).toBe(false)
    })

    test('o cliente não resolve e a Cloudflare esgota o tempo dela → sem token, `failed`', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      await act(async () => options['timeout-callback']!())
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
      expect(api.remove.mock.calls).toEqual([['w1']])
    })

    test('o painel sai da tela no meio da interação (o desafio foi junto): a tentativa acaba na hora, sem token (`left`), e o widget sai', async () => {
      const { api, seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      cleanup()
      await advance(0)
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(api.remove.mock.calls).toEqual([['w1']])
      expect(vi.getTimerCount()).toBe(0)
    })

    test('o painel sai da tela antes de qualquer interação: a tentativa também acaba na hora (`left`), e a resposta atrasada não muda nada', async () => {
      const { api, seen, options } = await challenged()
      cleanup()
      await advance(0)
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(api.remove.mock.calls).toEqual([['w1']])
      // a interação que a Cloudflare pedir depois não arma prazo nenhum
      await act(async () => {
        options['before-interactive-callback']!()
        options.callback('cf-token-tardio')
      })
      expect(seen.token).toEqual({ token: null, reason: 'left' })
      expect(vi.getTimerCount()).toBe(0)
    })

    // A resposta atrasada de um widget que já acabou não mexe na tentativa seguinte (P-1215).
    test('o fim da interação de uma tentativa que já acabou não esconde o desafio da tentativa seguinte', async () => {
      const { api, seen, options: first, hook } = await challenged()
      await advance(20_000)
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
      void hook.current.getToken()
      await advance(0)
      const second = api.render.mock.calls[1]![1]
      await act(async () => second['before-interactive-callback']!())
      expect(hook.current.interactive).toBe(true)
      await act(async () => first['after-interactive-callback']!())
      expect(hook.current.interactive).toBe(true)
    })

    test('a interação tem o teto dela: 5 min (a validade de um token) sem nenhuma resposta → sem token, `failed`', async () => {
      const { seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(299_999)
      expect(seen.token).toBeUndefined()
      await advance(1)
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
    })

    test('saiu da interação e a Cloudflare não responde: o prazo de 30 s volta a correr, inteiro', async () => {
      const { seen, options } = await challenged()
      await act(async () => options['before-interactive-callback']!())
      await advance(120_000)
      await act(async () => options['after-interactive-callback']!())
      await advance(29_999)
      expect(seen.token).toBeUndefined()
      await advance(1)
      expect(seen.token).toEqual({ token: null, reason: 'failed' })
    })
  })

  // O desafio é um iframe dentro do lugar do widget: quem o resolve fica com o foco nele, e o
  // widget sai da tela ao acabar. O foco volta a quem pediu a verificação, nunca ao `body`.
  describe('o foco quando o desafio sai da tela', () => {
    /** A tela com o botão que pede a verificação e o desafio (um controle dentro do lugar). */
    async function challengedFrom(askerFocused = true, { inPanel = false } = {}) {
      const { useTurnstile } = await vi.importActual<
        typeof import('@/components/Checkout/useTurnstile')
      >('@/components/Checkout/useTurnstile')
      const seen: { token?: TurnstileResult } = {}
      function Host() {
        const { getToken, container } = useTurnstile(TURNSTILE_TEST_SITE_KEY, 'pagamento')
        const content = (
          <>
            <input aria-label="outro campo" />
            {/* o campo seguro de um formulário de fora (o número do cartão no Brick) */}
            <iframe title="número do cartão" />
            <button onClick={() => void getToken().then((value) => (seen.token = value))}>
              enviar
            </button>
            <div>
              <div ref={container} />
            </div>
          </>
        )
        return inPanel ? (
          <div tabIndex={-1} data-testid="painel">
            {content}
          </div>
        ) : (
          content
        )
      }
      const view = render(<Host />)
      const api = fakeApi()
      api.execute.mockImplementation(() => undefined)
      const challenges = new Map<string, HTMLElement>()
      api.render.mockImplementation((place: HTMLElement, options: Options) => {
        const frame = document.createElement('button')
        frame.textContent = 'desafio'
        place.append(frame)
        challenges.set('w1', frame)
        Object.assign(frame, { options })
        return 'w1'
      })
      api.remove.mockImplementation((id: string) => void challenges.get(id)?.remove())
      Object.assign(window, { turnstile: api })
      await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
      const button = view.getByRole('button', { name: 'enviar' })
      if (askerFocused) button.focus()
      await act(async () => button.click())
      await advance(0)
      const options = api.render.mock.calls[0]![1]
      await act(async () => options['before-interactive-callback']!())
      const challenge = view.getByRole('button', { name: 'desafio' })
      challenge.focus()
      return { api, seen, options, button, view }
    }

    test.each([
      ['resolvido', (options: Options) => options.callback('cf-token-resolvido')],
      ['esgotado pela Cloudflare', (options: Options) => options['timeout-callback']!()],
    ])('desafio %s com o foco nele: o foco volta ao botão que pediu', async (_case, end) => {
      const { api, options, button } = await challengedFrom()
      await act(async () => end(options))
      await advance(0)
      expect(api.remove).toHaveBeenCalledWith('w1')
      expect(document.activeElement).toBe(button)
    })

    test('o foco já em outro campo quando o desafio acaba: fica onde está', async () => {
      const { api, options, view } = await challengedFrom()
      const other = view.getByLabelText('outro campo')
      other.focus()
      await act(async () => options.callback('cf-token-resolvido'))
      await advance(0)
      expect(api.remove).toHaveBeenCalledWith('w1')
      expect(document.activeElement).toBe(other)
    })

    // B8 do item 5 da revisão da etapa 11 (P-2467): quem pediu não serve de volta (ninguém, o
    // `body`; o campo seguro do cartão, que reabriria o teclado do celular; o botão que o
    // formulário de fora trocou ou travou). O foco vai ao painel em volta do desafio.
    describe('quem pediu não serve de volta: o painel em volta', () => {
      test('ninguém em foco ao pedir (o clique do mouse no Safari) → o painel', async () => {
        const { options, view } = await challengedFrom(false, { inPanel: true })
        await act(async () => options.callback('cf-token-resolvido'))
        await advance(0)
        expect(document.activeElement).toBe(view.getByTestId('painel'))
      })

      test('o campo seguro do cartão em foco ao pedir (o Enter no número) → o painel, nunca o campo', async () => {
        const { useTurnstile } = await vi.importActual<
          typeof import('@/components/Checkout/useTurnstile')
        >('@/components/Checkout/useTurnstile')
        let ask: (() => void) | undefined
        function Host() {
          const { getToken, container } = useTurnstile(TURNSTILE_TEST_SITE_KEY, 'pagamento')
          ask = () => void getToken()
          return (
            <div tabIndex={-1} data-testid="painel">
              <iframe title="número do cartão" />
              <div>
                <div ref={container} />
              </div>
            </div>
          )
        }
        const view = render(<Host />)
        const api = fakeApi()
        api.execute.mockImplementation(() => undefined)
        let frame: HTMLElement | undefined
        api.render.mockImplementation((place: HTMLElement) => {
          frame = document.createElement('button')
          frame.textContent = 'desafio'
          place.append(frame)
          return 'w1'
        })
        api.remove.mockImplementation(() => void frame?.remove())
        Object.assign(window, { turnstile: api })
        await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))
        view.getByTitle('número do cartão').focus()
        expect(document.activeElement).toBe(view.getByTitle('número do cartão'))
        await act(async () => ask!())
        await advance(0)
        const options = api.render.mock.calls[0]![1]
        frame!.focus()
        await act(async () => options.callback('cf-token-resolvido'))
        await advance(0)
        expect(document.activeElement).toBe(view.getByTestId('painel'))
      })

      test('o botão que pediu travou no meio (o formulário de fora o trocou) → o painel', async () => {
        const { options, button, view } = await challengedFrom(true, { inPanel: true })
        button.setAttribute('disabled', '')
        await act(async () => options.callback('cf-token-resolvido'))
        await advance(0)
        expect(document.activeElement).toBe(view.getByTestId('painel'))
      })

      test('o botão que pediu ainda serve → ele, não o painel', async () => {
        const { options, button } = await challengedFrom(true, { inPanel: true })
        await act(async () => options.callback('cf-token-resolvido'))
        await advance(0)
        expect(document.activeElement).toBe(button)
      })
    })

    test('pedida sem ninguém em foco (pelo código, não por um controle): o widget sai, sem erro', async () => {
      const { api, seen, options } = await challengedFrom(false)
      await act(async () => options.callback('cf-token-resolvido'))
      await advance(0)
      expect(api.remove).toHaveBeenCalledWith('w1')
      expect(seen.token).toEqual({ token: 'cf-token-resolvido' })
    })
  })

  test('o desafio deu erro (a Cloudflare recusou) → sem token, `failed`', async () => {
    const hook = await mountHook()
    const api = fakeApi()
    api.execute.mockImplementation(() => {
      const [, options] = api.render.mock.calls.at(-1)!
      queueMicrotask(() =>
        (options as Options & { 'error-callback': () => void })['error-callback'](),
      )
    })
    Object.assign(window, { turnstile: api })
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('load')))

    let token: TurnstileResult | undefined
    await act(async () => {
      token = await hook.current.getToken()
    })
    expect(token).toEqual({ token: null, reason: 'failed' })
    expect(vi.getTimerCount()).toBe(0)
  })

  test('script pendurado (nem carrega nem falha): em 30 s acaba sem token (`blocked`); se chegar depois, nada é desenhado e a tentativa seguinte funciona', async () => {
    const hook = await mountHook()
    const hung = scripts()[0]!
    let token: TurnstileResult | undefined
    void hook.current.getToken().then((value) => (token = value))
    await advance(29_999)
    expect(token).toBeUndefined()
    await advance(1)
    expect(token).toEqual({ token: null, reason: 'blocked' })
    // o prazo é só da tentativa: o script segue na página (`loadScript`), para nunca rodar 2 vezes
    expect(scripts()).toEqual([hung])

    // o script chega atrasado: a tentativa já acabou, nenhum widget órfão
    const api = fakeApi()
    Object.assign(window, { turnstile: api })
    await act(async () => void hung.dispatchEvent(new Event('load')))
    expect(api.render).not.toHaveBeenCalled()

    await act(async () => {
      token = await hook.current.getToken()
    })
    expect(token).toEqual({ token: 'cf-token-1' })
    // a tentativa seguinte usa a API do mesmo script: nada é baixado de novo
    expect(scripts()).toEqual([hung])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('o script não carrega (bloqueado): sai da página; a próxima tentativa carrega de novo e, falhando outra vez, acaba sem token (`blocked`)', async () => {
    const hook = await mountHook()
    await act(async () => void scripts()[0]!.dispatchEvent(new Event('error')))
    expect(scripts()).toHaveLength(0)

    let token: TurnstileResult | undefined
    await act(async () => {
      const pending = hook.current.getToken()
      await Promise.resolve()
      scripts()[0]!.dispatchEvent(new Event('error'))
      token = await pending
    })
    expect(token).toEqual({ token: null, reason: 'blocked' })
    expect(scripts()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
