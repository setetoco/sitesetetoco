import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AuthProvider, useAuth } from '@/providers/Auth'
import { settle } from '../helpers/settle'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Who() {
  const { user } = useAuth()
  return <p>{user === undefined ? 'conferindo' : (user?.email ?? 'ninguém')}</p>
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

  test.each([
    ['429 do limite por IP', async () => json({ errors: [] }, 429)],
    ['rede fora', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s: vira visitante, sem erro solto no navegador', async (_, reply) => {
    vi.stubGlobal('fetch', vi.fn(reply))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      render(
        <AuthProvider>
          <Who />
        </AuthProvider>,
      )
      await screen.findByText('ninguém')
      await settle(20)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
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
      expect(screen.getByTestId('chaves').textContent).toBe('login,logout,setUser,user'),
    )
  })
})
