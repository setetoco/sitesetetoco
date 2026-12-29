import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AuthProvider, ME_RETRY_MS, useAuth } from '@/providers/Auth'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Who() {
  const { user, unsure } = useAuth()
  return (
    <>
      <p>{user === undefined ? 'conferindo' : (user?.email ?? 'ninguém')}</p>
      <p data-testid="certeza">{unsure ? 'sem certeza' : 'certo'}</p>
    </>
  )
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Quem está logado: lido uma vez de `/api/users/me`, na mesma origem da página. */
describe('AuthProvider', () => {
  test('lê o usuário pela API da própria origem (caminho relativo)', async () => {
    const fetchMock = vi.fn(async () => json({ user: { id: 1, email: 'ana@exemplo.com' } }))
    vi.stubGlobal('fetch', fetchMock)
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await screen.findByText('ana@exemplo.com')
    expect(fetchMock).toHaveBeenCalledWith('/api/users/me', expect.anything())
  })

  // Quem tem conta não vira visitante por uma leitura que falhou (o checkout trocaria a
  // Entrega pelo login): "conferindo" enquanto tenta de novo; visitante só no fim.
  test.each([
    ['429 do limite por IP', async () => json({ errors: [] }, 429)],
    ['servidor fora (503)', async () => json({}, 503)],
    ['rede fora', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])(
    '%s: segue conferindo nas novas tentativas e só no fim vira visitante, sem erro solto',
    async (_, reply) => {
      vi.useFakeTimers()
      const fetchMock = vi.fn(reply)
      vi.stubGlobal('fetch', fetchMock)
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      try {
        render(
          <AuthProvider>
            <Who />
          </AuthProvider>,
        )
        for (const wait of ME_RETRY_MS) {
          await act(async () => vi.advanceTimersByTimeAsync(wait - 1))
          expect(screen.getByText('conferindo')).toBeTruthy()
          await act(async () => vi.advanceTimersByTimeAsync(1))
        }
        await act(async () => vi.advanceTimersByTimeAsync(0))
        expect(screen.getByText('ninguém')).toBeTruthy()
        // visitante sem o servidor ter dito: quem precisa da diferença a lê em `unsure`
        expect(screen.getByTestId('certeza').textContent).toBe('sem certeza')
        expect(fetchMock).toHaveBeenCalledTimes(ME_RETRY_MS.length + 1)
        await act(async () => vi.advanceTimersByTimeAsync(60_000))
        expect(fetchMock).toHaveBeenCalledTimes(ME_RETRY_MS.length + 1)
        expect(unhandled).not.toHaveBeenCalled()
      } finally {
        process.off('unhandledRejection', unhandled)
        vi.useRealTimers()
      }
    },
  )

  test('falhou e depois respondeu: a conta, nunca visitante no meio', async () => {
    vi.useFakeTimers()
    const seen: string[] = []
    function Track() {
      const { user } = useAuth()
      seen.push(user === undefined ? 'conferindo' : (user?.email ?? 'ninguém'))
      return null
    }
    try {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockRejectedValueOnce(new TypeError('Failed to fetch'))
          .mockResolvedValueOnce(json({}, 503))
          .mockResolvedValue(json({ user: { id: 1, email: 'ana@exemplo.com' } })),
      )
      render(
        <AuthProvider>
          <Track />
        </AuthProvider>,
      )
      await act(async () => vi.advanceTimersByTimeAsync(ME_RETRY_MS[0] + ME_RETRY_MS[1]))
      expect(seen.at(-1)).toBe('ana@exemplo.com')
      expect(seen).not.toContain('ninguém')
    } finally {
      vi.useRealTimers()
    }
  })

  test('saiu da tela no meio das tentativas: nenhuma leitura nova', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn(async () => json({}, 503))
      vi.stubGlobal('fetch', fetchMock)
      const { unmount } = render(
        <AuthProvider>
          <Who />
        </AuthProvider>,
      )
      await act(async () => vi.advanceTimersByTimeAsync(0))
      unmount()
      await act(async () => vi.advanceTimersByTimeAsync(60_000))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('saiu da tela com a leitura a caminho, que depois falhou: nenhuma leitura nova', async () => {
    vi.useFakeTimers()
    try {
      let answer = (_: Response) => {}
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)))
      vi.stubGlobal('fetch', fetchMock)
      const { unmount } = render(
        <AuthProvider>
          <Who />
        </AuthProvider>,
      )
      unmount()
      await act(async () => answer(json({}, 503)))
      await act(async () => vi.advanceTimersByTimeAsync(60_000))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a 1ª leitura chega atrasada depois do login (servidor frio): quem entrou continua', async () => {
    let answerMe = (_: Response) => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/users/me') return new Promise<Response>((r) => (answerMe = r))
        return json({ user: { id: 2, email: 'bia@exemplo.com' } })
      }),
    )
    function Login() {
      const { login } = useAuth()
      return (
        <button
          type="button"
          onClick={() => void login({ email: 'bia@exemplo.com', password: 'x' })}
        >
          Entrar
        </button>
      )
    }
    render(
      <AuthProvider>
        <Login />
        <Who />
      </AuthProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await screen.findByText('bia@exemplo.com')
    await act(async () => answerMe(json({ user: null })))
    expect(screen.getByText('bia@exemplo.com')).toBeTruthy()
  })

  // Passo 3.6.4 (P-1317): a tela de saída diz o que houve, pela rota da loja.
  describe('logout', () => {
    function Out({ onResult }: { onResult: (result: unknown) => void }) {
      const { logout } = useAuth()
      return (
        <button type="button" onClick={() => logout().then(onResult, onResult)}>
          Sair
        </button>
      )
    }
    const outWith = async (reply: () => Promise<Response>) => {
      const fetchMock = vi.fn(async (url: string) =>
        url === '/api/users/me' ? json({ user: { id: 1, email: 'ana@exemplo.com' } }) : reply(),
      )
      vi.stubGlobal('fetch', fetchMock)
      let result: unknown
      render(
        <AuthProvider>
          <Out onResult={(r) => (result = r)} />
          <Who />
        </AuthProvider>,
      )
      await screen.findByText('ana@exemplo.com')
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sair' })))
      await waitFor(() => expect(result).toBeDefined())
      expect(fetchMock).toHaveBeenCalledWith(
        '/conta/sair',
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      )
      return result
    }

    test.each(['signedOut', 'alreadyOut'])(
      '%s: a resposta da rota, e visitante',
      async (status) => {
        expect(await outWith(async () => json({ status }))).toBe(status)
        expect(screen.getByText('ninguém')).toBeTruthy()
      },
    )

    test.each([
      ['servidor fora (503)', async () => json({}, 503)],
      ['rede fora', async () => Promise.reject(new TypeError('Failed to fetch'))],
      ['200 sem o estado', async () => json({ ok: true })],
      ['200 com o corpo cortado', async () => new Response('{"sta', { status: 200 })],
    ])('%s: lança, e a conta continua', async (_, reply) => {
      expect(await outWith(reply)).toBeInstanceOf(Error)
      expect(screen.getByText('ana@exemplo.com')).toBeTruthy()
    })

    // Sem prazo, a tela ficaria em "Saindo da sua conta…", sem "Tentar de novo".
    test('o servidor não responde: lança em 10 s', async () => {
      const waits = vi.spyOn(globalThis, 'setTimeout')
      const aborted = async () => {
        const [, init] = vi.mocked(fetch).mock.calls.at(-1)! as [string, RequestInit]
        const [expire] = waits.mock.calls.find(([, ms]) => ms === 10_000) ?? []
        expect(expire, 'o prazo do pedido').toBeTypeOf('function')
        return new Promise<Response>((_, reject) => {
          init.signal!.addEventListener('abort', () => reject(new Error('prazo')))
          ;(expire as () => void)()
        })
      }
      expect(await outWith(aborted)).toMatchObject({ message: 'prazo' })
      waits.mockRestore()
    })
  })

  test('o contexto só tem o que a loja usa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ user: null })),
    )
    function Keys() {
      return <p data-testid="chaves">{Object.keys(useAuth()).sort().join(',')}</p>
    }
    render(
      <AuthProvider>
        <Keys />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('chaves').textContent).toBe('login,logout,setUser,unsure,user'),
    )
  })

  test('o servidor diz "visitante": é certeza; e quem entra depois de as leituras falharem também', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ user: null })),
    )
    const { unmount } = render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByText('ninguém')).toBeTruthy())
    expect(screen.getByTestId('certeza').textContent).toBe('certo')
    unmount()

    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
          url === '/api/users/login'
            ? json({ user: { id: 1, email: 'ana@exemplo.com' } })
            : json({}, 503),
        ),
      )
      function SignIn() {
        const { login } = useAuth()
        return <button onClick={() => void login({ email: 'a', password: 'b' })}>entrar</button>
      }
      render(
        <AuthProvider>
          <Who />
          <SignIn />
        </AuthProvider>,
      )
      await act(async () => vi.advanceTimersByTimeAsync(ME_RETRY_MS[0] + ME_RETRY_MS[1]))
      expect(screen.getByTestId('certeza').textContent).toBe('sem certeza')
      await act(async () => {
        screen.getByRole('button', { name: 'entrar' }).click()
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(screen.getByText('ana@exemplo.com')).toBeTruthy()
      expect(screen.getByTestId('certeza').textContent).toBe('certo')
    } finally {
      vi.useRealTimers()
    }
  })
})
