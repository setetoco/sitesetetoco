import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ACCOUNT_API_COPY, postAccount } from '@/components/Account/accountApi'
import { FORGOT_COPY, ForgotPasswordForm } from '@/components/Account/ForgotPasswordForm'
import { RESET_COPY, ResetPasswordForm } from '@/components/Account/ResetPasswordForm'
import { SIGN_IN_COPY, SignInForm } from '@/components/Account/SignInForm'
import { SIGN_UP_COPY, SignUpForm } from '@/components/Account/SignUpForm'
import { TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { AuthProvider, LOGIN_REFUSED } from '@/providers/Auth'

/**
 * Passo 3.6.1: as telas da conta em português (entrar, criar conta com o código, esqueci a senha
 * e a nova senha), sobre as rotas da loja. Depois de entrar, sempre: a junção do carrinho, o
 * aviso dela guardado para a página seguinte e a página inteira no destino.
 */
const flow = vi.hoisted(() => ({
  join: vi.fn(),
  reload: vi.fn(),
  order: [] as string[],
}))
vi.mock('@/components/Cart/useJoinGuestCart', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Cart/useJoinGuestCart')>()),
  useJoinGuestCart: () => flow.join,
  reloadTo: (url: string) => {
    flow.order.push(`página ${url}`)
    flow.reload(url)
  },
}))

type Reply = { status?: number; body?: unknown } | 'offline' | Promise<never>
let replies: Record<string, Reply | Reply[]>
const calls: { url: string; body: unknown }[] = []

const respond = (reply: Reply) => {
  if (reply === 'offline') throw new TypeError('sem rede')
  if (reply instanceof Promise) return reply
  return new Response(JSON.stringify(reply.body ?? { ok: true }), {
    status: reply.status ?? 200,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(() => {
  calls.length = 0
  flow.order.length = 0
  flow.join.mockReset()
  flow.join.mockImplementation(async () => {
    flow.order.push('junção')
    return { status: 'none' }
  })
  flow.reload.mockReset()
  sessionStorage.clear()
  replies = { '/api/users/me': { body: { user: null } } }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      const reply = replies[url]
      if (!reply) throw new Error(`rota inesperada: ${url}`)
      return respond(Array.isArray(reply) ? (reply.length > 1 ? reply.shift()! : reply[0]!) : reply)
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sent = (url: string) => calls.filter((call) => call.url === url).map((call) => call.body)
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (name: string | RegExp) =>
  act(async () => fireEvent.click(screen.getByRole('button', { name })))
const status = () =>
  screen
    .getAllByRole('status')
    .map((node) => node.textContent)
    .filter(Boolean)

const withAuth = (node: React.ReactNode) => render(<AuthProvider>{node}</AuthProvider>)
const ACCOUNT = { id: 9, email: 'ana@exemplo.com.br', roles: ['customer'] }

describe('postAccount: a resposta vira a mensagem da tela', () => {
  test.each([
    ['sem rede', 'offline' as const, 0, ACCOUNT_API_COPY.offline, undefined],
    ['limite (429) da loja', { status: 429, body: { error: 'Calma.' } }, 429, 'Calma.', undefined],
    ['limite (429) sem texto', { status: 429, body: {} }, 429, TOO_MANY_REQUESTS, undefined],
    [
      'servidor fora (503)',
      { status: 503, body: {} },
      503,
      ACCOUNT_API_COPY.unavailable,
      undefined,
    ],
    [
      'recusa sem texto da loja',
      { status: 401, body: { errors: [{ message: 'The email…' }] } },
      401,
      'Recusada.',
      undefined,
    ],
    [
      'recusa da loja, com o campo',
      { status: 400, body: { error: 'Senha curta.', field: 'password' } },
      400,
      'Senha curta.',
      'password',
    ],
    [
      'regra da senha do Payload (ValidationError)',
      {
        status: 400,
        body: {
          errors: [{ message: 'x', data: { errors: [{ path: 'password', message: 'Curta.' }] } }],
        },
      },
      400,
      'Curta.',
      'password',
    ],
  ])('%s', async (_, reply, httpStatus, message, field) => {
    replies['/rota'] = reply
    const outcome = await postAccount('/rota', {}, { refused: 'Recusada.' })
    expect(outcome).toEqual({ ok: false, status: httpStatus, message, ...(field ? { field } : {}) })
  })

  test('manda JSON com o cookie e sem cache', async () => {
    const fetchMock = vi.mocked(fetch)
    replies['/rota'] = { body: { ok: true } }
    expect(await postAccount('/rota', { a: 1 })).toEqual({ ok: true })
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    })
  })
})

describe('Entrar', () => {
  const renderSignIn = () =>
    withAuth(
      <SignInForm
        titleAs="h1"
        redirect="/checkout/entrega"
        links={{ signUp: { href: '/create-account' }, forgot: { href: '/forgot-password' } }}
      />,
    )
  const fill = () => {
    type(SIGN_IN_COPY.email, ' ana@exemplo.com.br ')
    type(SIGN_IN_COPY.password, 'senha-da-ana')
  }

  test('vazio: o resumo dos erros, sem ir ao servidor', async () => {
    renderSignIn()
    await click(SIGN_IN_COPY.submit)
    expect(screen.getByText('Corrija os campos marcados:')).toBeTruthy()
    expect(screen.getAllByText(SIGN_IN_COPY.emailRequired).length).toBeGreaterThan(0)
    expect(sent('/api/users/login')).toEqual([])
  })

  test('entrou: a junção, o aviso dela guardado e só depois a página inteira no destino', async () => {
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    flow.join.mockImplementation(async () => {
      flow.order.push('junção')
      return { status: 'joined', adjusted: true }
    })
    renderSignIn()
    fill()
    await click(SIGN_IN_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalled())
    expect(sent('/api/users/login')).toEqual([
      { email: 'ana@exemplo.com.br', password: 'senha-da-ana' },
    ])
    expect(flow.join).toHaveBeenCalledWith(9)
    expect(flow.order).toEqual(['junção', 'página /checkout/entrega'])
    expect(sessionStorage.getItem('cart_join_notice')).toBe('adjusted')
  })

  test('a junção lança: a conta já entrou, o aviso é de falha e a página segue', async () => {
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    flow.join.mockRejectedValue(new Error('x'))
    renderSignIn()
    fill()
    await click(SIGN_IN_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/checkout/entrega'))
    expect(sessionStorage.getItem('cart_join_notice')).toBe('failed')
  })

  test('recusado: a mesma frase para tudo (o servidor não diz qual), e o botão volta a valer', async () => {
    replies['/api/users/login'] = {
      status: 401,
      body: { errors: [{ message: 'The email or password provided is incorrect.' }] },
    }
    renderSignIn()
    fill()
    await click(SIGN_IN_COPY.submit)
    expect(status()).toEqual([LOGIN_REFUSED])
    expect(flow.join).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: SIGN_IN_COPY.submit }).getAttribute('aria-disabled'),
    ).toBeNull()
  })

  test('enviando: o botão fica ocupado, e o 2º clique não entra de novo', async () => {
    let answer!: () => void
    replies['/api/users/login'] = new Promise<never>(
      (_, reject) => (answer = () => reject(new TypeError('x'))),
    )
    renderSignIn()
    fill()
    await click(SIGN_IN_COPY.submit)
    // Enviando: o rótulo vira "Enviando…" (o botão é o mesmo).
    const busy = screen.getByRole('button', { name: /Enviando/ })
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    await act(async () => fireEvent.click(busy))
    expect(sent('/api/users/login')).toHaveLength(1)
    await act(async () => answer())
  })

  test('os links da conta: esqueci a senha e criar conta', () => {
    renderSignIn()
    expect(screen.getByRole('link', { name: SIGN_IN_COPY.forgot }).getAttribute('href')).toBe(
      '/forgot-password',
    )
    expect(screen.getByRole('link', { name: SIGN_IN_COPY.signUp }).getAttribute('href')).toBe(
      '/create-account',
    )
  })
})

describe('Criar conta', () => {
  const renderSignUp = () =>
    withAuth(<SignUpForm titleAs="h1" redirect="/account" links={{ signIn: { href: '/login' } }} />)
  const fill = (password = 'senha-boa-123') => {
    type(SIGN_UP_COPY.name, ' Ana Souza ')
    type(SIGN_UP_COPY.email, ' ana@exemplo.com.br ')
    type(/^Senha/, password)
  }
  const toCode = async () => {
    replies['/conta/cadastro'] = { body: { ok: true } }
    renderSignUp()
    fill()
    await click(SIGN_UP_COPY.submit)
  }

  test('manda nome, e-mail e senha à rota da loja e pede o código, com o foco no título novo', async () => {
    await toCode()
    expect(sent('/conta/cadastro')).toEqual([
      { name: 'Ana Souza', email: 'ana@exemplo.com.br', password: 'senha-boa-123' },
    ])
    const title = screen.getByRole('heading', { name: SIGN_UP_COPY.codeTitle })
    expect(document.activeElement).toBe(title)
    expect(screen.getByText(SIGN_UP_COPY.codeIntro('ana@exemplo.com.br'))).toBeTruthy()
  })

  test('senha fora da regra: a frase do servidor no campo da senha', async () => {
    replies['/conta/cadastro'] = {
      status: 400,
      body: { error: 'A senha precisa ter pelo menos 8 caracteres.', field: 'password' },
    }
    renderSignUp()
    fill('curta')
    await click(SIGN_UP_COPY.submit)
    const field = screen.getByLabelText(/^Senha/)
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(
      screen.getAllByText('A senha precisa ter pelo menos 8 caracteres.').length,
    ).toBeGreaterThan(0)
  })

  test('código certo: confirma com a mesma senha, entra e segue como no "Entrar"', async () => {
    await toCode()
    replies['/conta/codigo'] = { body: { ok: true } }
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    type(SIGN_UP_COPY.code, ' 123456 ')
    await click(SIGN_UP_COPY.confirm)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/account'))
    expect(sent('/conta/codigo')).toEqual([
      { email: 'ana@exemplo.com.br', code: '123456', password: 'senha-boa-123' },
    ])
    expect(sent('/api/users/login')).toEqual([
      { email: 'ana@exemplo.com.br', password: 'senha-boa-123' },
    ])
  })

  test('código fora do formato: o erro no campo, sem ir ao servidor', async () => {
    await toCode()
    type(SIGN_UP_COPY.code, '12a')
    await click(SIGN_UP_COPY.confirm)
    expect(screen.getAllByText(SIGN_UP_COPY.codeFormat).length).toBeGreaterThan(0)
    expect(sent('/conta/codigo')).toEqual([])
  })

  test('código errado: a frase; "Enviar outro código" pede outro e avisa que só o último vale', async () => {
    await toCode()
    replies['/conta/codigo'] = { status: 400, body: {} }
    type(SIGN_UP_COPY.code, '000000')
    await click(SIGN_UP_COPY.confirm)
    expect(status()).toEqual([SIGN_UP_COPY.wrongCode])
    replies['/conta/reenviar'] = { body: { ok: true } }
    await click(SIGN_UP_COPY.resend)
    expect(sent('/conta/reenviar')).toEqual([{ email: 'ana@exemplo.com.br' }])
    expect(status()).toEqual([SIGN_UP_COPY.resent])
  })

  test('o código confirmou e só a entrada falhou: o próximo envio só entra (o código usado não vale de novo)', async () => {
    await toCode()
    replies['/conta/codigo'] = { body: { ok: true } }
    replies['/api/users/login'] = [
      { status: 429, body: { error: 'Calma.' } },
      { body: { user: ACCOUNT } },
    ]
    type(SIGN_UP_COPY.code, '123456')
    await click(SIGN_UP_COPY.confirm)
    expect(status()).toEqual(['Calma.'])
    await click(SIGN_UP_COPY.confirm)
    await waitFor(() => expect(flow.reload).toHaveBeenCalled())
    expect(sent('/conta/codigo')).toHaveLength(1)
    expect(sent('/api/users/login')).toHaveLength(2)
  })

  // P-1166: a mesma conta por confirmar, cadastrada de novo em 1 minuto, não troca a senha; com a
  // senha de volta no campo, corrigir só o e-mail não cai nesse caso.
  test('"Trocar o e-mail": o formulário volta com o nome, o e-mail e a senha', async () => {
    await toCode()
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: SIGN_UP_COPY.changeEmail })),
    )
    expect((screen.getByLabelText(SIGN_UP_COPY.name) as HTMLInputElement).value).toBe('Ana Souza')
    expect((screen.getByLabelText(SIGN_UP_COPY.email) as HTMLInputElement).value).toBe(
      'ana@exemplo.com.br',
    )
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).value).toBe('senha-boa-123')
  })
})

describe('Esqueci a senha', () => {
  const renderForgot = () =>
    render(<ForgotPasswordForm titleAs="h1" links={{ signIn: { href: '/login' } }} />)

  test('manda o e-mail e diz o mesmo com ou sem conta, com o foco no título novo', async () => {
    replies['/api/users/forgot-password'] = { body: { message: 'ok' } }
    renderForgot()
    type(FORGOT_COPY.email, ' ana@exemplo.com.br ')
    await click(FORGOT_COPY.submit)
    expect(sent('/api/users/forgot-password')).toEqual([{ email: 'ana@exemplo.com.br' }])
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: FORGOT_COPY.sentTitle }),
    )
    expect(screen.getByText(FORGOT_COPY.sent('ana@exemplo.com.br'))).toBeTruthy()
  })

  test('limite: a frase do limite, e o formulário fica', async () => {
    replies['/api/users/forgot-password'] = { status: 429, body: { errors: [{ message: 'x' }] } }
    renderForgot()
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(status()).toEqual([TOO_MANY_REQUESTS])
    expect(screen.getByRole('button', { name: FORGOT_COPY.submit })).toBeTruthy()
  })
})

describe('Nova senha (link do e-mail)', () => {
  const TOKEN = 'a'.repeat(40)
  const open = (hash: string) => {
    window.history.replaceState(null, '', `/reset-password${hash}`)
    return withAuth(<ResetPasswordForm />)
  }
  afterEach(() => window.history.replaceState(null, '', '/'))

  test('o token sai do endereço na hora; a senha nova entra na conta e segue para a conta', async () => {
    replies['/api/users/reset-password'] = { body: { user: ACCOUNT } }
    open(`#token=${TOKEN}`)
    await waitFor(() => expect(window.location.hash).toBe(''))
    expect(window.location.pathname).toBe('/reset-password')
    type(/^Nova senha/, 'senha-nova-123')
    await click(RESET_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/account'))
    expect(sent('/api/users/reset-password')).toEqual([
      { token: TOKEN, password: 'senha-nova-123' },
    ])
  })

  test('modo estrito (montar duas vezes): o token lido na 1ª vez continua valendo', async () => {
    replies['/api/users/reset-password'] = { body: { user: ACCOUNT } }
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
    render(
      <StrictMode>
        <AuthProvider>
          <ResetPasswordForm />
        </AuthProvider>
      </StrictMode>,
    )
    await waitFor(() => expect(window.location.hash).toBe(''))
    expect(screen.queryByText(RESET_COPY.incomplete)).toBeNull()
    type(/^Nova senha/, 'senha-nova-123')
    await click(RESET_COPY.submit)
    expect(sent('/api/users/reset-password')).toEqual([
      { token: TOKEN, password: 'senha-nova-123' },
    ])
  })

  test('admin: segue para o painel, sem levar o carrinho do aparelho (o admin não compra)', async () => {
    replies['/api/users/reset-password'] = { body: { user: { ...ACCOUNT, roles: ['admin'] } } }
    open(`#token=${TOKEN}`)
    type(/^Nova senha/, 'senha-nova-do-painel')
    await click(RESET_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/admin'))
    expect(flow.join).not.toHaveBeenCalled()
  })

  test('link sem token: pede um novo, sem formulário', async () => {
    open('')
    await screen.findByText(RESET_COPY.incomplete)
    expect(screen.queryByRole('button', { name: RESET_COPY.submit })).toBeNull()
    expect(screen.getByRole('link', { name: RESET_COPY.askAgain }).getAttribute('href')).toBe(
      '/forgot-password',
    )
  })

  test('link vencido (403): o formulário sai, o foco vai ao título e a tela pede um link novo', async () => {
    replies['/api/users/reset-password'] = {
      status: 403,
      body: { errors: [{ message: 'Token…' }] },
    }
    open(`#token=${TOKEN}`)
    type(/^Nova senha/, 'senha-nova-123')
    await click(RESET_COPY.submit)
    expect(status()).toEqual([RESET_COPY.expired])
    expect(screen.queryByRole('button', { name: RESET_COPY.submit })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: RESET_COPY.title }))
  })

  test('senha fora da regra: a frase no campo, e o link segue valendo', async () => {
    replies['/api/users/reset-password'] = {
      status: 400,
      body: {
        errors: [{ message: 'x', data: { errors: [{ path: 'password', message: 'Curta.' }] } }],
      },
    }
    open(`#token=${TOKEN}`)
    type(/^Nova senha/, 'curta')
    await click(RESET_COPY.submit)
    expect(screen.getByLabelText(/^Nova senha/).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('button', { name: RESET_COPY.submit })).toBeTruthy()
  })
})
