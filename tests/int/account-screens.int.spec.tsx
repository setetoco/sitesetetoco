import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { AccountGate, GATE_COPY } from '@/components/Account/AccountGate'
import { SETTINGS_COPY, AccountSettings } from '@/components/Account/AccountSettings'
import { ACCOUNT_API_COPY, postAccount } from '@/components/Account/accountApi'
import { FORGOT_COPY, ForgotPasswordForm } from '@/components/Account/ForgotPasswordForm'
import { RESET_COPY, ResetPasswordForm } from '@/components/Account/ResetPasswordForm'
import { SIGN_IN_COPY, SignInForm } from '@/components/Account/SignInForm'
import { LEAVING_TIMEOUT_MS } from '@/components/Account/useLeaving'
import { forgetPendingSignUp, PENDING_SIGN_UP_KEY } from '@/components/Account/pendingSignUp'
import { JOIN_STARTED_KEY, notedGuestCart } from '@/components/Cart/useJoinGuestCart'
import {
  RESEND_INTERVAL_MS,
  resetSignUpSends,
  SIGN_UP_COPY,
  SignUpForm,
} from '@/components/Account/SignUpForm'
import { ACCOUNT_MESSAGES } from '@/lib/auth/accountRoute'
import { CODE_RESEND_INTERVAL_MS } from '@/lib/auth/emailCode'
import { TURNSTILE_INTERACTIVE } from '@/components/Turnstile/TurnstileSlot'
import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from '@/lib/rateLimit/messages'
import { BLOCKED, ROBOT } from '@/lib/turnstileMessages'
import { AuthProvider, LOGIN_REFUSED, useAuth } from '@/providers/Auth'

import { axeViolations } from '../helpers/axe'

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

/** O anti-robô falso (o hook de verdade é provado em checkout-pix-turnstile): o token, ou o motivo. */
const turnstile = vi.hoisted(() => ({
  /** A Cloudflare pedindo o clique agora. */
  interactive: false,
  getToken:
    vi.fn<
      () => Promise<{ token: string } | { token: null; reason: 'blocked' | 'failed' | 'left' }>
    >(),
}))
vi.mock('@/components/Checkout/useTurnstile', () => ({
  useTurnstile: () => ({
    getToken: turnstile.getToken,
    container: { current: null },
    interactive: turnstile.interactive,
  }),
}))
const HUMAN = 'token-humano'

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
  turnstile.getToken.mockReset()
  turnstile.getToken.mockResolvedValue({ token: HUMAN })
  resetSignUpSends()
  calls.length = 0
  flow.order.length = 0
  flow.join.mockReset()
  flow.join.mockImplementation(async () => {
    flow.order.push('junção')
    return { status: 'none' }
  })
  flow.reload.mockReset()
  sessionStorage.clear()
  for (const key of ['cart', 'cart_secret', JOIN_STARTED_KEY]) localStorage.removeItem(key)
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
/** O `setFocus` do react-hook-form leva o foco num `setTimeout`: ele chega logo depois do clique. */
const focusMovesTo = (element: Element) =>
  waitFor(() => expect(document.activeElement).toBe(element))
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
      'pedido sem IP recusado pelo Payload (503, formato do Payload)',
      { status: 503, body: { errors: [{ message: NO_CLIENT_IP }] } },
      503,
      NO_CLIENT_IP,
      undefined,
    ],
    [
      'outro 503 do Payload, em inglês: o texto da loja',
      { status: 503, body: { errors: [{ message: 'Service Unavailable' }] } },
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
    [
      'senha atual errada na troca de senha (ValidationError do currentPassword)',
      {
        status: 400,
        body: {
          errors: [
            {
              message: 'x',
              data: {
                errors: [{ path: 'currentPassword', message: 'Senha atual incorreta.' }],
              },
            },
          ],
        },
      },
      400,
      'Senha atual incorreta.',
      'currentPassword',
    ],
  ])('%s', async (_, reply, httpStatus, message, field) => {
    replies['/rota'] = reply
    const outcome = await postAccount('/rota', {}, { refused: 'Recusada.' })
    expect(outcome).toEqual({ ok: false, status: httpStatus, message, ...(field ? { field } : {}) })
  })

  test('PATCH quando pedido (mudar a conta pelo Payload)', async () => {
    const fetchMock = vi.mocked(fetch)
    replies['/rota'] = { body: { doc: { id: 9 } } }
    expect(await postAccount('/rota', { name: 'Ana' }, { method: 'PATCH' })).toEqual({ ok: true })
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'PATCH', credentials: 'include' })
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

  test.each([
    ['/account', '/admin'],
    ['/checkout/entrega', '/checkout/entrega'],
  ])('admin, destino %s: vai a %s, sem a junção do carrinho', async (redirect, expected) => {
    replies['/api/users/login'] = { body: { user: { ...ACCOUNT, roles: ['admin'] } } }
    withAuth(
      <SignInForm
        titleAs="h1"
        redirect={redirect}
        links={{ signUp: { href: '/x' }, forgot: { href: '/x' } }}
      />,
    )
    fill()
    await click(SIGN_IN_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith(expected))
    expect(flow.join).not.toHaveBeenCalled()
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
    withAuth(
      <SignUpForm
        titleAs="h1"
        redirect="/account"
        links={{ signIn: { href: '/login' }, forgot: { href: '/forgot-password' } }}
      />,
    )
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
      {
        name: 'Ana Souza',
        email: 'ana@exemplo.com.br',
        password: 'senha-boa-123',
        turnstileToken: HUMAN,
      },
    ])
    const title = screen.getByRole('heading', { name: SIGN_UP_COPY.codeTitle })
    expect(document.activeElement).toBe(title)
    // Um e-mail comprido não tem onde quebrar: sem isto, estoura o cartão num celular de 320 px.
    expect(screen.getByText(SIGN_UP_COPY.codeIntro('ana@exemplo.com.br')).className).toContain(
      'wrap-anywhere',
    )
  })

  // O nome da conta é o da Entrega (`nameRule`): nome e sobrenome, com a frase de lá.
  test.each(['', 'Ana', 'Ana 2'])(
    'nome "%s": apontado no campo, com a frase da Entrega, e nada é mandado',
    async (name) => {
      renderSignUp()
      type(SIGN_UP_COPY.name, name)
      type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
      type(/^Senha/, 'senha-boa-123')
      await click(SIGN_UP_COPY.submit)
      const field = screen.getByLabelText(SIGN_UP_COPY.name)
      expect(field.getAttribute('aria-invalid')).toBe('true')
      expect(screen.getAllByText('Digite seu nome e sobrenome.').length).toBeGreaterThan(0)
      expect(sent('/conta/cadastro')).toEqual([])
    },
  )

  test('nome com emoji: apontado no campo, com a frase do emoji (D-0114), e nada é mandado', async () => {
    renderSignUp()
    type(SIGN_UP_COPY.name, 'Ana Silva🌿')
    type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
    type(/^Senha/, 'senha-boa-123')
    await click(SIGN_UP_COPY.submit)
    expect(screen.getByLabelText(SIGN_UP_COPY.name).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByText('Digite o nome sem emoji.').length).toBeGreaterThan(0)
    expect(sent('/conta/cadastro')).toEqual([])
  })

  // A regra do e-mail da loja (`emailRule`), com a frase da Entrega: o campo é apontado, e nada
  // sai (o servidor só responderia "Confira os dados e tente de novo.").
  test.each(['maria@gmail', 'maria', 'maria@@exemplo.com'])(
    'e-mail mal escrito (%s): apontado no campo, com a frase, e nada é mandado',
    async (email) => {
      renderSignUp()
      type(SIGN_UP_COPY.name, 'Ana Souza')
      type(SIGN_UP_COPY.email, email)
      type(/^Senha/, 'senha-boa-123')
      await click(SIGN_UP_COPY.submit)
      const field = screen.getByLabelText(SIGN_UP_COPY.email)
      expect(field.getAttribute('aria-invalid')).toBe('true')
      expect(
        screen.getAllByText('Digite um e-mail válido, como nome@exemplo.com.').length,
      ).toBeGreaterThan(0)
      expect(sent('/conta/cadastro')).toEqual([])
    },
  )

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

  test('código errado: a frase; "Reenviar código" pede outro e avisa que só o último vale', async () => {
    await toCode()
    replies['/conta/codigo'] = { status: 400, body: {} }
    type(SIGN_UP_COPY.code, '000000')
    await click(SIGN_UP_COPY.confirm)
    expect(status()).toEqual([SIGN_UP_COPY.wrongCode])
    replies['/conta/reenviar'] = { body: { ok: true } }
    await click(SIGN_UP_COPY.resend)
    expect(sent('/conta/reenviar')).toEqual([
      {
        name: 'Ana Souza',
        email: 'ana@exemplo.com.br',
        password: 'senha-boa-123',
        turnstileToken: HUMAN,
      },
    ])
    expect(status()).toEqual([SIGN_UP_COPY.resent])
  })

  test('a frase do código recusado é a mesma na tela e na rota do cadastro', () => {
    expect(SIGN_UP_COPY.wrongCode).toBe(ACCOUNT_MESSAGES.wrongSignUpCode)
    expect(SIGN_UP_COPY.wrongCode).toContain(SIGN_UP_COPY.forgot)
    expect(SIGN_UP_COPY.resent).toContain(SIGN_UP_COPY.forgot)
  })

  describe('o passo do código tem saída', () => {
    const link = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

    test('"Entrar" e "Esqueci minha senha" ficam à mão, com o "Corrigir o e-mail"', async () => {
      await toCode()
      expect(link(SIGN_UP_COPY.signIn)).toBe('/login')
      expect(link(SIGN_UP_COPY.forgot)).toBe('/forgot-password')
      expect(screen.getByRole('button', { name: SIGN_UP_COPY.changeEmail })).toBeTruthy()
    })

    test('a resposta do código se perdeu e a conta já confirmou: a recusa seguinte aponta as saídas', async () => {
      await toCode()
      replies['/conta/codigo'] = [
        'offline',
        { status: 400, body: { error: ACCOUNT_MESSAGES.wrongSignUpCode } },
      ]
      type(SIGN_UP_COPY.code, '123456')
      await click(SIGN_UP_COPY.confirm)
      expect(status()).toEqual([ACCOUNT_API_COPY.offline])
      await click(SIGN_UP_COPY.confirm)
      expect(status()).toEqual([SIGN_UP_COPY.wrongCode])
      expect(link(SIGN_UP_COPY.signIn)).toBe('/login')
      expect(link(SIGN_UP_COPY.forgot)).toBe('/forgot-password')
    })

    test('a cota do dia acabou (o "Reenviar" responde igual e nada chega): a frase aponta o "Esqueci minha senha"', async () => {
      await toCode()
      replies['/conta/reenviar'] = { body: { ok: true } }
      await click(SIGN_UP_COPY.resend)
      expect(status()).toEqual([SIGN_UP_COPY.resent])
      expect(link(SIGN_UP_COPY.forgot)).toBe('/forgot-password')
    })
  })

  describe('a página recarregada no passo do código', () => {
    /** A aba segue a mesma; a memória da página (a senha e o minuto dos envios) se perde. */
    const reload = () => {
      cleanup()
      resetSignUpSends()
      renderSignUp()
    }
    /** Tudo o que a aba guarda, menos a marca da última saída (`conta_saida_vista`, nada pessoal). */
    const stored = () =>
      Object.fromEntries(
        Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)!)
          .filter((key) => key !== 'conta_saida_vista')
          .map((key) => [key, sessionStorage.getItem(key)]),
      )

    test('a aba guarda só o nome e o e-mail do cadastro por confirmar, nunca a senha', async () => {
      await toCode()
      expect(Object.keys(stored())).toEqual([PENDING_SIGN_UP_KEY])
      expect(JSON.parse(stored()[PENDING_SIGN_UP_KEY]!)).toEqual({
        name: 'Ana Souza',
        email: 'ana@exemplo.com.br',
      })
      expect(JSON.stringify(stored())).not.toContain('senha-boa-123')
    })

    test('o passo volta, sem puxar o foco, e pede a senha de novo', async () => {
      await toCode()
      reload()
      const title = screen.getByRole('heading', { name: SIGN_UP_COPY.codeTitle })
      expect(document.activeElement).not.toBe(title)
      expect(screen.getByText(SIGN_UP_COPY.codeIntro('ana@exemplo.com.br'))).toBeTruthy()
      const password = screen.getByLabelText(/^Senha/)
      expect((password as HTMLInputElement).value).toBe('')
      expect(password.getAttribute('type')).toBe('password')
      expect(password.getAttribute('autocomplete')).toBe('current-password')
      expect(screen.getByText(SIGN_UP_COPY.passwordAgain)).toBeTruthy()
    })

    test('sem recarregar, o passo não pede a senha', async () => {
      await toCode()
      expect(screen.queryByLabelText(/^Senha/)).toBeNull()
    })

    test('confirma e entra com a senha digitada na volta', async () => {
      await toCode()
      reload()
      replies['/conta/codigo'] = { body: { ok: true } }
      replies['/api/users/login'] = { body: { user: ACCOUNT } }
      type(SIGN_UP_COPY.code, '123456')
      type(/^Senha/, 'senha-boa-123')
      await click(SIGN_UP_COPY.confirm)
      await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/account'))
      expect(sent('/conta/codigo')).toEqual([
        { email: 'ana@exemplo.com.br', code: '123456', password: 'senha-boa-123' },
      ])
      expect(sent('/api/users/login')).toEqual([
        { email: 'ana@exemplo.com.br', password: 'senha-boa-123' },
      ])
    })

    // A conta que entra apaga o cadastro guardado antes de juntar o carrinho: o passo, que na
    // volta só existe pelo guardado, segue na tela, ocupado, até a página sair.
    test('na volta, confirmou e o carrinho ainda está sendo juntado: o passo do código segue na tela, ocupado', async () => {
      await toCode()
      reload()
      replies['/conta/codigo'] = { body: { ok: true } }
      replies['/api/users/login'] = { body: { user: ACCOUNT } }
      flow.join.mockImplementation(() => new Promise<never>(() => {}))
      type(SIGN_UP_COPY.code, '123456')
      type(/^Senha/, 'senha-boa-123')
      await click(SIGN_UP_COPY.confirm)
      await waitFor(() => expect(flow.join).toHaveBeenCalled())
      expect(stored()).toEqual({})
      expect(screen.getByRole('heading', { name: SIGN_UP_COPY.codeTitle })).toBeTruthy()
      expect(screen.queryByRole('heading', { name: SIGN_UP_COPY.title })).toBeNull()
      expect(status()).toContain('Enviando…')
    })

    // O guardado que sai sem a conta entrar (o "Sair" de outra aba, outra conta que entrou): o
    // passo do código, com o e-mail de quem digitou, sai da tela junto.
    test('na volta, o cadastro guardado sai sem a conta entrar: o passo do código dá lugar ao formulário', async () => {
      await toCode()
      reload()
      expect(screen.getByRole('heading', { name: SIGN_UP_COPY.codeTitle })).toBeTruthy()
      act(() => forgetPendingSignUp())
      expect(screen.queryByRole('heading', { name: SIGN_UP_COPY.codeTitle })).toBeNull()
      expect(screen.getByRole('heading', { name: SIGN_UP_COPY.title })).toBeTruthy()
      expect(document.body.textContent).not.toContain('ana@exemplo.com.br')
    })

    test('sem a senha: o erro no campo, e nem o código nem o "Reenviar" vão ao servidor', async () => {
      await toCode()
      reload()
      type(SIGN_UP_COPY.code, '123456')
      await click(SIGN_UP_COPY.confirm)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordAgainRequired).length).toBeGreaterThan(0)
      expect(sent('/conta/codigo')).toEqual([])
      // O "Confirmar" com erro devolve o foco ao campo também num `setTimeout` (o `handleSubmit`
      // do react-hook-form): ele roda antes. Depois, o clique leva o foco ao botão, como no
      // navegador, e só o "Reenviar" pode trazê-lo de volta ao campo.
      await act(() => new Promise((resolve) => setTimeout(resolve)))
      const resend = screen.getByRole('button', { name: SIGN_UP_COPY.resend })
      act(() => resend.focus())
      expect(document.activeElement).toBe(resend)
      await click(SIGN_UP_COPY.resend)
      expect(sent('/conta/reenviar')).toEqual([])
      const password = screen.getByLabelText(/^Senha/)
      expect(password.getAttribute('aria-invalid')).toBe('true')
      await focusMovesTo(password)
    })

    test('dois cliques seguidos no "Reenviar código" na volta: um pedido só', async () => {
      await toCode()
      reload()
      replies['/conta/reenviar'] = { body: { ok: true } }
      type(/^Senha/, 'senha-boa-123')
      const resend = screen.getByRole('button', { name: SIGN_UP_COPY.resend })
      await act(async () => {
        fireEvent.click(resend)
        fireEvent.click(resend)
      })
      await waitFor(() => expect(status()).toEqual([SIGN_UP_COPY.resent]))
      expect(sent('/conta/reenviar')).toHaveLength(1)
    })

    test('outra senha na volta: o "Reenviar código" manda o nome e a senha de agora, que passam a valer com o código novo', async () => {
      await toCode()
      reload()
      replies['/conta/reenviar'] = { body: { ok: true } }
      replies['/conta/codigo'] = { body: { ok: true } }
      replies['/api/users/login'] = { body: { user: ACCOUNT } }
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.resend)
      expect(sent('/conta/reenviar')).toEqual([
        {
          name: 'Ana Souza',
          email: 'ana@exemplo.com.br',
          password: 'outra-senha-456',
          turnstileToken: HUMAN,
        },
      ])
      expect(status()).toEqual([SIGN_UP_COPY.resent])
      type(SIGN_UP_COPY.code, '654321')
      await click(SIGN_UP_COPY.confirm)
      await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/account'))
      expect(sent('/conta/codigo')).toEqual([
        { email: 'ana@exemplo.com.br', code: '654321', password: 'outra-senha-456' },
      ])
    })

    test('a senha da volta fora da regra: o "Reenviar" traz a frase do servidor no campo', async () => {
      await toCode()
      reload()
      replies['/conta/reenviar'] = {
        status: 400,
        body: { error: 'A senha precisa ter pelo menos 8 caracteres.', field: 'password' },
      }
      type(/^Senha/, 'curta')
      await click(SIGN_UP_COPY.resend)
      const password = screen.getByLabelText(/^Senha/)
      expect(password.getAttribute('aria-invalid')).toBe('true')
      await focusMovesTo(password)
      expect(
        screen.getAllByText('A senha precisa ter pelo menos 8 caracteres.').length,
      ).toBeGreaterThan(0)
      expect(status()).toEqual([])
    })

    test('entrou: a aba esquece o cadastro por confirmar', async () => {
      await toCode()
      replies['/conta/codigo'] = { body: { ok: true } }
      replies['/api/users/login'] = { body: { user: ACCOUNT } }
      type(SIGN_UP_COPY.code, '123456')
      await click(SIGN_UP_COPY.confirm)
      await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/account'))
      expect(stored()).toEqual({})
    })

    test('"Corrigir o e-mail": a aba esquece, e a página recarregada abre o formulário', async () => {
      await toCode()
      await click(SIGN_UP_COPY.changeEmail)
      expect(stored()).toEqual({})
      reload()
      expect(screen.getByRole('heading', { name: SIGN_UP_COPY.title })).toBeTruthy()
    })

    test('"Corrigir o e-mail" na volta: o formulário traz o nome e o e-mail, sem senha', async () => {
      await toCode()
      reload()
      await click(SIGN_UP_COPY.changeEmail)
      expect((screen.getByLabelText(SIGN_UP_COPY.name) as HTMLInputElement).value).toBe('Ana Souza')
      expect((screen.getByLabelText(SIGN_UP_COPY.email) as HTMLInputElement).value).toBe(
        'ana@exemplo.com.br',
      )
      expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).value).toBe('')
    })

    test.each([
      ['texto que não é JSON', 'x{'],
      ['sem o e-mail', JSON.stringify({ name: 'Ana Souza' })],
      ['nome vazio', JSON.stringify({ name: '', email: 'ana@exemplo.com.br' })],
      ['e-mail torto', JSON.stringify({ name: 'Ana Souza', email: 'ana' })],
      ['nome comprido demais', JSON.stringify({ name: `Ana ${'a'.repeat(77)}`, email: 'a@b.co' })],
      // As regras do cadastro: o que a rota recusaria não volta ao passo do código, sem campo para corrigir.
      ['só o primeiro nome', JSON.stringify({ name: 'Ana', email: 'ana@exemplo.com.br' })],
      ['e-mail sem ponto no domínio', JSON.stringify({ name: 'Ana Souza', email: 'ana@gmail' })],
    ])('o guardado torto (%s) não vale: abre o formulário', (_name, value) => {
      sessionStorage.setItem(PENDING_SIGN_UP_KEY, value)
      renderSignUp()
      expect(screen.getByRole('heading', { name: SIGN_UP_COPY.title })).toBeTruthy()
    })

    test('acessibilidade (axe) na volta, com os erros à mostra', async () => {
      await toCode()
      cleanup()
      resetSignUpSends()
      const { container } = renderSignUp()
      await click(SIGN_UP_COPY.confirm)
      expect(await axeViolations(container)).toEqual([])
    })
  })

  // Anti-robô (decisão 7 da parte 6): sem token, nada vai ao servidor.
  test.each([
    ['não carregou', 'blocked', BLOCKED],
    ['não passou', 'failed', ROBOT],
  ] as const)('a verificação %s: o texto dela, e nada enviado', async (_name, reason, message) => {
    turnstile.getToken.mockResolvedValue({ token: null, reason })
    renderSignUp()
    fill()
    await click(SIGN_UP_COPY.submit)
    expect(sent('/conta/cadastro')).toEqual([])
    expect(status()).toEqual([message])
    expect(screen.getByRole('button', { name: SIGN_UP_COPY.submit })).toBeTruthy()
  })

  test('a tela saiu antes do token: nada enviado e nada dito', async () => {
    turnstile.getToken.mockResolvedValue({ token: null, reason: 'left' })
    renderSignUp()
    fill()
    await click(SIGN_UP_COPY.submit)
    expect(sent('/conta/cadastro')).toEqual([])
    expect(status()).toEqual([])
  })

  test('o servidor recusou o token (403): o texto do anti-robô', async () => {
    replies['/conta/cadastro'] = { status: 403, body: { error: ROBOT } }
    renderSignUp()
    fill()
    await click(SIGN_UP_COPY.submit)
    expect(status()).toEqual([ROBOT])
  })

  test('"Reenviar código" sem token: o texto, e nada enviado', async () => {
    await toCode()
    turnstile.getToken.mockResolvedValue({ token: null, reason: 'failed' })
    replies['/conta/reenviar'] = { body: { ok: true } }
    await click(SIGN_UP_COPY.resend)
    expect(sent('/conta/reenviar')).toEqual([])
    expect(status()).toEqual([ROBOT])
    // O botão volta a funcionar (sai do "enviando").
    const resend = screen.getByRole('button', { name: SIGN_UP_COPY.resend })
    expect(resend.getAttribute('aria-disabled')).not.toBe('true')
  })

  test('cada envio pede um token novo (o da Cloudflare vale uma vez)', async () => {
    await toCode()
    replies['/conta/reenviar'] = { body: { ok: true } }
    await click(SIGN_UP_COPY.resend)
    expect(turnstile.getToken).toHaveBeenCalledTimes(2)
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
    // O link que tinha o foco saiu da tela: o foco vai ao título, nunca ao `<body>`.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: SIGN_UP_COPY.title }))
    expect((screen.getByLabelText(SIGN_UP_COPY.name) as HTMLInputElement).value).toBe('Ana Souza')
    expect((screen.getByLabelText(SIGN_UP_COPY.email) as HTMLInputElement).value).toBe(
      'ana@exemplo.com.br',
    )
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).value).toBe('senha-boa-123')
  })

  // D-0052 (lote da parte 3, D2; P-1166): o mesmo e-mail com outra senha antes de 1 minuto do
  // último envio não troca a senha no servidor (o envio não cabe). A tela avisa, sem mandar.
  describe('outra senha antes de 1 minuto do último envio', () => {
    const back = () =>
      act(async () =>
        fireEvent.click(screen.getByRole('button', { name: SIGN_UP_COPY.changeEmail })),
      )
    const clock = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(ms)
    const T0 = 1_800_000_000_000
    afterEach(() => vi.restoreAllMocks())

    test('o minuto da tela é o do servidor', () => {
      expect(RESEND_INTERVAL_MS).toBe(CODE_RESEND_INTERVAL_MS)
    })

    test('a tela avisa no campo da senha, e nada vai ao servidor', async () => {
      clock(T0)
      await toCode()
      await back()
      clock(T0 + 59_000)
      // o mesmo endereço, escrito de outro jeito
      type(SIGN_UP_COPY.email, ' ANA@Exemplo.com.br')
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordWait).length).toBeGreaterThan(0)
      expect(screen.getByLabelText(/^Senha/).getAttribute('aria-invalid')).toBe('true')
      expect(sent('/conta/cadastro')).toHaveLength(1)
    })

    test('passado 1 minuto, manda', async () => {
      clock(T0)
      await toCode()
      await back()
      clock(T0 + 60_000)
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(sent('/conta/cadastro')).toHaveLength(2)
    })

    // Como no servidor: o "Reenviar código" fora do minuto manda (o minuto recomeça); dentro
    // dele, não manda (o minuto não muda).
    test('o "Reenviar código" fora do minuto recomeça o minuto; dentro dele, não', async () => {
      clock(T0)
      await toCode()
      replies['/conta/reenviar'] = { body: { ok: true } }
      clock(T0 + 30_000)
      await click(SIGN_UP_COPY.resend)
      clock(T0 + 61_000)
      await click(SIGN_UP_COPY.resend)
      await back()
      clock(T0 + 100_000)
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordWait).length).toBeGreaterThan(0)
      expect(sent('/conta/cadastro')).toHaveLength(1)
      clock(T0 + 121_000)
      await click(SIGN_UP_COPY.submit)
      expect(sent('/conta/cadastro')).toHaveLength(2)
    })

    test('o "Reenviar código" dentro do minuto não empurra o minuto', async () => {
      clock(T0)
      await toCode()
      replies['/conta/reenviar'] = { body: { ok: true } }
      clock(T0 + 30_000)
      await click(SIGN_UP_COPY.resend)
      await back()
      clock(T0 + 60_000)
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(sent('/conta/cadastro')).toHaveLength(2)
    })

    // O bloco da conta troca de vista e volta: o passo do código reaparece pedindo a senha, e a
    // página ainda lembra a hora e a senha do último envio.
    test('o formulário montado de novo volta ao passo do código, e o "Reenviar" com outra senha ainda avisa', async () => {
      clock(T0)
      await toCode()
      cleanup()
      renderSignUp()
      replies['/conta/reenviar'] = { body: { ok: true } }
      clock(T0 + 59_000)
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.resend)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordWait).length).toBeGreaterThan(0)
      const password = screen.getByLabelText(/^Senha/)
      expect(password.getAttribute('aria-invalid')).toBe('true')
      await focusMovesTo(password)
      expect(sent('/conta/reenviar')).toEqual([])
      clock(T0 + 60_000)
      await click(SIGN_UP_COPY.resend)
      expect(sent('/conta/reenviar')).toHaveLength(1)
      expect(screen.queryByText(SIGN_UP_COPY.passwordWait)).toBeNull()
    })

    test('o formulário montado de novo e o "Corrigir o e-mail": outra senha ainda avisa', async () => {
      clock(T0)
      await toCode()
      cleanup()
      renderSignUp()
      await back()
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordWait).length).toBeGreaterThan(0)
      expect(sent('/conta/cadastro')).toHaveLength(1)
    })

    test('e-mail A, depois B, e A de novo com outra senha: ainda avisa', async () => {
      clock(T0)
      await toCode()
      await back()
      type(SIGN_UP_COPY.email, 'ana.souza@exemplo.com.br')
      await click(SIGN_UP_COPY.submit)
      await back()
      type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(screen.getAllByText(SIGN_UP_COPY.passwordWait).length).toBeGreaterThan(0)
      expect(sent('/conta/cadastro')).toHaveLength(2)
    })

    test('outro e-mail (ou a mesma senha) manda na hora', async () => {
      clock(T0)
      await toCode()
      await back()
      type(SIGN_UP_COPY.email, 'ana.souza@exemplo.com.br')
      type(/^Senha/, 'outra-senha-456')
      await click(SIGN_UP_COPY.submit)
      expect(sent('/conta/cadastro')).toHaveLength(2)
      await back()
      type(SIGN_UP_COPY.email, ' ANA.souza@exemplo.com.br ')
      await click(SIGN_UP_COPY.submit)
      expect(sent('/conta/cadastro')).toHaveLength(3)
    })
  })
})

/**
 * A página pode recarregar ou fechar entre o login e a junção do carrinho. Por isso, antes de
 * cada pedido que entra na conta, a tela anota o carrinho de convidado do aparelho
 * (`noteGuestCart`); a loja que abrir já com a conta retoma a junção (`useGuestCartResume`,
 * `CartJoinWatch`). A junção destes testes é falsa: de verdade, é ela que apaga a anotação.
 */
describe('o carrinho de convidado anotado antes de entrar', () => {
  const GUEST = { cartID: '41', secret: 'segredo-do-aparelho' }
  const guestOnDevice = () => {
    localStorage.setItem('cart', GUEST.cartID)
    localStorage.setItem('cart_secret', GUEST.secret)
  }
  const never = new Promise<never>(() => {})
  const signIn = async () => {
    withAuth(
      <SignInForm
        titleAs="h1"
        redirect="/checkout/entrega"
        links={{ signUp: { href: '/x' }, forgot: { href: '/x' } }}
      />,
    )
    type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
    type(SIGN_IN_COPY.password, 'senha-da-ana')
    await click(SIGN_IN_COPY.submit)
  }

  test('"Entrar": anotado já com o pedido no ar', async () => {
    guestOnDevice()
    replies['/api/users/login'] = never
    await signIn()
    expect(sent('/api/users/login')).toHaveLength(1)
    expect(notedGuestCart()).toEqual(GUEST)
  })

  // A resposta de uma entrada anterior pode ter se perdido com a sessão já aberta: a recusa
  // seguinte não apaga a anotação. Ela só vale até o próximo pedido de entrada, que a reescreve.
  test.each([
    ['e-mail ou senha errados (401)', { status: 401, body: { errors: [{ message: 'x' }] } }],
    ['tentativas demais (429)', { status: 429, body: { error: 'x' } }],
    ['sem rede', 'offline'],
    ['a loja falhou (500)', { status: 500, body: {} }],
  ] as const)('"Entrar" que não entra, %s: a anotação fica', async (_name, reply) => {
    guestOnDevice()
    replies['/api/users/login'] = reply
    await signIn()
    await waitFor(() => expect(status().length).toBeGreaterThan(0))
    expect(notedGuestCart()).toEqual(GUEST)
  })

  test('quem entrou foi o admin, que não compra: a anotação sai', async () => {
    guestOnDevice()
    replies['/api/users/login'] = { body: { user: { ...ACCOUNT, roles: ['admin'] } } }
    await signIn()
    await waitFor(() => expect(flow.reload).toHaveBeenCalled())
    expect(flow.join).not.toHaveBeenCalled()
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test('a cliente entrou: a anotação fica até a junção concluir (aqui a junção é falsa)', async () => {
    guestOnDevice()
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    await signIn()
    await waitFor(() => expect(flow.reload).toHaveBeenCalled())
    expect(notedGuestCart()).toEqual(GUEST)
  })

  test('sem carrinho de convidado no aparelho: a anotação de antes sai ao pedir', async () => {
    localStorage.setItem(
      JOIN_STARTED_KEY,
      JSON.stringify({ cartID: '77', secret: 'velho', savedAt: Date.now() }),
    )
    replies['/api/users/login'] = never
    await signIn()
    expect(sent('/api/users/login')).toHaveLength(1)
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
  })

  test('o código do cadastro: anotado quando o login é pedido, depois do código aceito', async () => {
    guestOnDevice()
    replies['/conta/cadastro'] = { body: { ok: true } }
    replies['/conta/codigo'] = { body: { ok: true } }
    replies['/api/users/login'] = never
    withAuth(
      <SignUpForm
        titleAs="h1"
        redirect="/checkout/entrega"
        links={{ signIn: { href: '/x' }, forgot: { href: '/x' } }}
      />,
    )
    type(SIGN_UP_COPY.name, 'Ana Souza')
    type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
    type(/^Senha/, 'senha-boa-123')
    await click(SIGN_UP_COPY.submit)
    expect(localStorage.getItem(JOIN_STARTED_KEY)).toBeNull()
    type(SIGN_UP_COPY.code, '123456')
    await click(SIGN_UP_COPY.confirm)
    expect(sent('/api/users/login')).toHaveLength(1)
    expect(notedGuestCart()).toEqual(GUEST)
  })

  describe('a senha nova (entra na conta)', () => {
    const TOKEN = 'a'.repeat(40)
    const reset = async () => {
      window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
      withAuth(<ResetPasswordForm />)
      await waitFor(() => expect(window.location.hash).toBe(''))
      type(/^Nova senha/, 'senha-nova-123')
      await click(RESET_COPY.submit)
    }
    afterEach(() => window.history.replaceState(null, '', '/'))

    test('anotado já com o pedido no ar', async () => {
      guestOnDevice()
      replies['/api/users/reset-password'] = never
      await reset()
      expect(sent('/api/users/reset-password')).toHaveLength(1)
      expect(notedGuestCart()).toEqual(GUEST)
    })
  })
})

describe('Esqueci a senha', () => {
  const renderForgot = () =>
    render(<ForgotPasswordForm titleAs="h1" links={{ signIn: { href: '/login' } }} />)

  // P-1723, D-0058: o desafio da Cloudflare não fica mudo; o texto vem numa região viva.
  test('a Cloudflare pede o clique: a frase aparece perto do botão, anunciada', () => {
    turnstile.interactive = true
    try {
      renderForgot()
      const line = screen.getByText(TURNSTILE_INTERACTIVE)
      expect(line.getAttribute('role')).toBe('status')
      expect(line.className).not.toContain('sr-only')
      // O lugar do widget volta ao fluxo para o desafio aparecer abaixo da frase.
      expect(line.nextElementSibling?.className).not.toContain('absolute')
    } finally {
      turnstile.interactive = false
    }
  })

  test('sem o clique, a região viva existe vazia e não ocupa espaço', () => {
    renderForgot()
    const status = screen
      .getAllByRole('status')
      .find((element) => element.className.includes('sr-only'))
    expect(status?.textContent).toBe('')
    expect(screen.queryByText(TURNSTILE_INTERACTIVE)).toBeNull()
    // O widget invisível já põe a moldura dele no lugar: fora do fluxo, o botão não pula.
    expect(status?.nextElementSibling?.className).toContain('absolute')
  })

  test('e-mail vazio que passou da tela (400 do servidor): pede o e-mail, não "tente de novo"', async () => {
    replies['/api/users/forgot-password'] = {
      status: 400,
      body: { errors: [{ message: 'Informe o seu e-mail.' }] },
    }
    renderForgot()
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(status()).toEqual([FORGOT_COPY.emailRequired])
  })

  test('manda o e-mail e diz o mesmo com ou sem conta, com o foco no título novo', async () => {
    replies['/api/users/forgot-password'] = { body: { message: 'ok' } }
    renderForgot()
    type(FORGOT_COPY.email, ' ana@exemplo.com.br ')
    await click(FORGOT_COPY.submit)
    expect(sent('/api/users/forgot-password')).toEqual([
      { email: 'ana@exemplo.com.br', turnstileToken: HUMAN },
    ])
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: FORGOT_COPY.sentTitle }),
    )
    // Um e-mail comprido não tem onde quebrar: sem isto, estoura o cartão num celular de 320 px.
    expect(screen.getByText(FORGOT_COPY.sent('ana@exemplo.com.br')).className).toContain(
      'wrap-anywhere',
    )
  })

  test.each([
    ['não carregou', 'blocked', BLOCKED],
    ['não passou', 'failed', ROBOT],
  ] as const)('a verificação %s: o texto dela, e nada enviado', async (_name, reason, message) => {
    turnstile.getToken.mockResolvedValue({ token: null, reason })
    renderForgot()
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(sent('/api/users/forgot-password')).toEqual([])
    expect(status()).toEqual([message])
  })

  test('a tela saiu antes do token: nada enviado e nada dito', async () => {
    turnstile.getToken.mockResolvedValue({ token: null, reason: 'left' })
    renderForgot()
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(sent('/api/users/forgot-password')).toEqual([])
    expect(status()).toEqual([])
  })

  test('o servidor recusou o token (403): o texto do anti-robô', async () => {
    replies['/api/users/forgot-password'] = { status: 403, body: { error: ROBOT } }
    renderForgot()
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(status()).toEqual([ROBOT])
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

describe('Minha conta (passo 3.6.2)', () => {
  const ANA = { id: 9, name: 'Ana Souza', email: 'ana@exemplo.com.br' }
  const openSettings = () => withAuth(<AccountSettings account={ANA} />)
  const region = (name: string) => within(screen.getByRole('region', { name }))
  const typeIn = (part: ReturnType<typeof region>, label: string | RegExp, value: string) =>
    fireEvent.change(part.getByLabelText(label), { target: { value } })
  const clickIn = (part: ReturnType<typeof region>, name: string) =>
    act(async () => fireEvent.click(part.getByRole('button', { name })))
  const patches = () => sent('/api/users/9')

  test('abre pronta com a conta do servidor: o título, o nome e o e-mail', () => {
    openSettings()
    expect(screen.getByRole('heading', { level: 1, name: SETTINGS_COPY.title })).toBeTruthy()
    expect((screen.getByLabelText(SETTINGS_COPY.name) as HTMLInputElement).value).toBe('Ana Souza')
    // Um e-mail comprido não tem onde quebrar: sem isto, estoura o cartão num celular de 320 px.
    expect(screen.getByText(SETTINGS_COPY.currentEmail(ANA.email)).className).toContain(
      'wrap-anywhere',
    )
  })

  describe('nome', () => {
    test('salva só o nome, pelo PATCH da conta, e diz que salvou', async () => {
      replies['/api/users/9'] = { body: { doc: { ...ANA, name: 'Ana Maria' } } }
      openSettings()
      const part = region(SETTINGS_COPY.nameTitle)
      typeIn(part, SETTINGS_COPY.name, '  Ana Maria ')
      await clickIn(part, SETTINGS_COPY.saveName)
      expect(patches()).toEqual([{ name: 'Ana Maria' }])
      expect(part.getByRole('status').textContent).toBe(SETTINGS_COPY.nameSaved)
    })

    test('a conta lida antes segue com o que a resposta não traz (o papel)', async () => {
      replies['/api/users/me'] = { body: { user: { ...ANA, roles: ['admin'] } } }
      replies['/api/users/9'] = { body: { doc: { ...ANA, name: 'Ana Maria' } } }
      const seen: unknown[] = []
      const Spy = () => {
        seen.push(useAuth().user)
        return null
      }
      withAuth(
        <>
          <AccountSettings account={ANA} />
          <Spy />
        </>,
      )
      await waitFor(() => expect(seen.at(-1)).toMatchObject({ roles: ['admin'] }))
      const part = region(SETTINGS_COPY.nameTitle)
      typeIn(part, SETTINGS_COPY.name, 'Ana Maria')
      await clickIn(part, SETTINGS_COPY.saveName)
      expect(seen.at(-1)).toMatchObject({ name: 'Ana Maria', roles: ['admin'] })
    })

    test.each(['   ', 'Ana', 'Ana .'])(
      'nome "%s" (vazio, sem sobrenome, parte sem letra): o erro no campo, com a frase da Entrega, e nada sai',
      async (name) => {
        openSettings()
        const part = region(SETTINGS_COPY.nameTitle)
        typeIn(part, SETTINGS_COPY.name, name)
        await clickIn(part, SETTINGS_COPY.saveName)
        expect(part.getByLabelText(SETTINGS_COPY.name).getAttribute('aria-invalid')).toBe('true')
        expect(part.getAllByText('Digite seu nome e sobrenome.').length).toBeGreaterThan(0)
        expect(patches()).toEqual([])
      },
    )

    test('nome com emoji: o erro no campo, com a frase do emoji (D-0114), e nada sai', async () => {
      openSettings()
      const part = region(SETTINGS_COPY.nameTitle)
      typeIn(part, SETTINGS_COPY.name, 'Ana Maria🌿')
      await clickIn(part, SETTINGS_COPY.saveName)
      expect(part.getByLabelText(SETTINGS_COPY.name).getAttribute('aria-invalid')).toBe('true')
      expect(part.getAllByText('Digite o nome sem emoji.').length).toBeGreaterThan(0)
      expect(patches()).toEqual([])
    })
  })

  describe('senha', () => {
    const fillPassword = (part: ReturnType<typeof region>) => {
      typeIn(part, SETTINGS_COPY.currentPassword, 'senha-de-agora')
      typeIn(part, /^Nova senha/, 'senha-nova-123')
    }

    test('troca com a senha atual; os campos se esvaziam', async () => {
      replies['/api/users/9'] = { body: { doc: ANA } }
      openSettings()
      const part = region(SETTINGS_COPY.passwordTitle)
      fillPassword(part)
      await clickIn(part, SETTINGS_COPY.savePassword)
      expect(patches()).toEqual([{ currentPassword: 'senha-de-agora', password: 'senha-nova-123' }])
      expect(part.getByRole('status').textContent).toBe(SETTINGS_COPY.passwordSaved)
      expect((part.getByLabelText(SETTINGS_COPY.currentPassword) as HTMLInputElement).value).toBe(
        '',
      )
      expect((part.getByLabelText(/^Nova senha/) as HTMLInputElement).value).toBe('')
    })

    test.each([
      ['a senha atual errada', 'currentPassword', SETTINGS_COPY.currentPassword],
      ['a nova fora da regra', 'password', /^Nova senha/],
    ] as const)('%s: a frase do servidor no campo', async (_, path, label) => {
      replies['/api/users/9'] = {
        status: 400,
        body: { errors: [{ message: 'x', data: { errors: [{ path, message: 'Frase.' }] } }] },
      }
      openSettings()
      const part = region(SETTINGS_COPY.passwordTitle)
      fillPassword(part)
      await clickIn(part, SETTINGS_COPY.savePassword)
      expect(part.getByLabelText(label).getAttribute('aria-invalid')).toBe('true')
      expect(part.getAllByText('Frase.').length).toBeGreaterThan(0)
    })

    test('sem a senha atual: o erro no campo, e nada sai', async () => {
      openSettings()
      const part = region(SETTINGS_COPY.passwordTitle)
      typeIn(part, /^Nova senha/, 'senha-nova-123')
      await clickIn(part, SETTINGS_COPY.savePassword)
      expect(part.getAllByText(SETTINGS_COPY.currentPasswordRequired).length).toBeGreaterThan(0)
      expect(patches()).toEqual([])
    })
  })

  describe('e-mail', () => {
    const NEW = 'ana.nova@exemplo.com.br'
    const ask = async () => {
      openSettings()
      await clickIn(region(SETTINGS_COPY.emailTitle), SETTINGS_COPY.changeEmail)
      const part = region(SETTINGS_COPY.emailTitle)
      typeIn(part, SETTINGS_COPY.newEmail, ` ${NEW} `)
      typeIn(part, SETTINGS_COPY.currentPassword, 'senha-de-agora')
      await clickIn(part, SETTINGS_COPY.sendCode)
    }

    test('pede com a senha atual; o código vem do endereço novo e só ele troca o e-mail', async () => {
      replies['/conta/email'] = { body: { ok: true } }
      replies['/conta/email/codigo'] = { body: { ok: true } }
      replies['/api/users/me'] = [
        { body: { user: null } },
        { body: { user: { ...ANA, email: NEW } } },
      ]
      await ask()
      expect(sent('/conta/email')).toEqual([{ email: NEW, password: 'senha-de-agora' }])
      const title = screen.getByRole('heading', { name: SETTINGS_COPY.codeTitle })
      expect(document.activeElement).toBe(title)
      // Um e-mail comprido não tem onde quebrar: sem isto, estoura o cartão num celular de 320 px.
      expect(screen.getByText(SETTINGS_COPY.codeIntro(NEW)).className).toContain('wrap-anywhere')
      const part = region(SETTINGS_COPY.codeTitle)
      typeIn(part, SETTINGS_COPY.code, ' 123456 ')
      await clickIn(part, SETTINGS_COPY.confirmCode)
      expect(sent('/conta/email/codigo')).toEqual([{ code: '123456' }])
      await waitFor(() => expect(screen.getByText(SETTINGS_COPY.currentEmail(NEW))).toBeTruthy())
      expect(region(SETTINGS_COPY.emailTitle).getByRole('status').textContent).toBe(
        SETTINGS_COPY.emailChanged(NEW),
      )
    })

    test('o mesmo e-mail da conta: o erro no campo, e nada sai', async () => {
      openSettings()
      await clickIn(region(SETTINGS_COPY.emailTitle), SETTINGS_COPY.changeEmail)
      const part = region(SETTINGS_COPY.emailTitle)
      typeIn(part, SETTINGS_COPY.newEmail, 'ANA@exemplo.com.br')
      typeIn(part, SETTINGS_COPY.currentPassword, 'senha-de-agora')
      await clickIn(part, SETTINGS_COPY.sendCode)
      expect(part.getAllByText(SETTINGS_COPY.sameEmail).length).toBeGreaterThan(0)
      expect(sent('/conta/email')).toEqual([])
    })

    test('e-mail novo mal escrito: apontado no campo, com a frase, e nada sai', async () => {
      openSettings()
      await clickIn(region(SETTINGS_COPY.emailTitle), SETTINGS_COPY.changeEmail)
      const part = region(SETTINGS_COPY.emailTitle)
      typeIn(part, SETTINGS_COPY.newEmail, 'maria@gmail')
      typeIn(part, SETTINGS_COPY.currentPassword, 'senha-de-agora')
      await clickIn(part, SETTINGS_COPY.sendCode)
      expect(part.getByLabelText(SETTINGS_COPY.newEmail).getAttribute('aria-invalid')).toBe('true')
      expect(
        part.getAllByText('Digite um e-mail válido, como nome@exemplo.com.').length,
      ).toBeGreaterThan(0)
      expect(sent('/conta/email')).toEqual([])
    })

    test('senha atual errada: a frase no campo da senha', async () => {
      replies['/conta/email'] = {
        status: 400,
        body: { error: 'Senha atual incorreta.', field: 'password' },
      }
      await ask()
      const part = region(SETTINGS_COPY.emailTitle)
      expect(part.getByLabelText(SETTINGS_COPY.currentPassword).getAttribute('aria-invalid')).toBe(
        'true',
      )
      expect(part.getAllByText('Senha atual incorreta.').length).toBeGreaterThan(0)
    })

    test('código errado: a frase da rota; "Pedir outro código" volta com o endereço', async () => {
      replies['/conta/email'] = { body: { ok: true } }
      replies['/conta/email/codigo'] = { status: 400, body: { error: 'Código incorreto.' } }
      await ask()
      const part = region(SETTINGS_COPY.codeTitle)
      // O código colado com um espaço na frente não é cortado: o campo não tem teto.
      const code = part.getByLabelText(SETTINGS_COPY.code)
      expect(code.getAttribute('maxlength')).toBeNull()
      expect(code.getAttribute('aria-required')).toBe('true')
      typeIn(part, SETTINGS_COPY.code, ' 000000')
      await clickIn(part, SETTINGS_COPY.confirmCode)
      expect(sent('/conta/email/codigo')).toEqual([{ code: '000000' }])
      expect(part.getByRole('status').textContent).toBe('Código incorreto.')
      await clickIn(part, SETTINGS_COPY.askAgain)
      expect(
        (
          region(SETTINGS_COPY.emailTitle).getByLabelText(
            SETTINGS_COPY.newEmail,
          ) as HTMLInputElement
        ).value,
      ).toBe(NEW)
    })
  })
})

// Passo 3.6.3: sem login, a Entrega mostra o bloco da conta no lugar do formulário.
describe('Bloco da conta no checkout', () => {
  const renderGate = () =>
    withAuth(
      <>
        <h1>Entrega</h1>
        <AccountGate redirect="/checkout/entrega" />
      </>,
    )
  /** O link entre as vistas é um botão comum (`type="button"`), não o envio do formulário. */
  const go = (name: string) =>
    act(async () => {
      const link = screen
        .getAllByRole('button', { name })
        .find((button) => button.getAttribute('type') === 'button')
      fireEvent.click(link!)
    })
  const title = (name: string) => screen.getByRole('heading', { level: 2, name })

  test('abre no "Entrar", com a introdução, sem tirar o foco de onde está (também no StrictMode)', () => {
    withAuth(
      <StrictMode>
        <h1>Entrega</h1>
        <AccountGate redirect="/checkout/entrega" />
      </StrictMode>,
    )
    expect(screen.getByText(GATE_COPY.intro)).toBeTruthy()
    expect(title(SIGN_IN_COPY.title)).toBeTruthy()
    expect(document.activeElement).toBe(document.body)
  })

  test('com outra frase de cima (`intro`, a da sessão que acabou): ela no lugar da introdução', () => {
    const intro = 'A sua sessão terminou. Entre de novo para continuar a compra.'
    withAuth(<AccountGate redirect="/checkout/entrega" intro={intro} />)
    expect(screen.getByText(intro)).toBeTruthy()
    expect(screen.queryByText(GATE_COPY.intro)).toBeNull()
    expect(title(SIGN_IN_COPY.title)).toBeTruthy()
  })

  test('"Criar conta", "Esqueci a senha" e a volta trocam no lugar, com o foco no título novo', async () => {
    renderGate()
    await go(SIGN_IN_COPY.signUp)
    expect(document.activeElement).toBe(title(SIGN_UP_COPY.title))
    expect(screen.queryByRole('heading', { name: SIGN_IN_COPY.title })).toBeNull()
    await go(SIGN_UP_COPY.signIn)
    expect(document.activeElement).toBe(title(SIGN_IN_COPY.title))
    await go(SIGN_IN_COPY.forgot)
    expect(document.activeElement).toBe(title(FORGOT_COPY.title))
    await go(FORGOT_COPY.back)
    expect(document.activeElement).toBe(title(SIGN_IN_COPY.title))
    // a introdução fica em todas as vistas
    expect(screen.getByText(GATE_COPY.intro)).toBeTruthy()
  })

  // O e-mail já digitado não é pedido de novo ao trocar de vista (WCAG 3.3.7).
  test('o e-mail digitado segue de uma vista à outra, e o que ela corrigir numa vale na seguinte', async () => {
    renderGate()
    const email = () => (screen.getByLabelText(/^E-mail/) as HTMLInputElement).value
    type(SIGN_IN_COPY.email, ' ana@exemplo.com.br ')
    await go(SIGN_IN_COPY.signUp)
    expect(email()).toBe('ana@exemplo.com.br')
    type(SIGN_UP_COPY.email, 'ana.souza@exemplo.com.br')
    await go(SIGN_UP_COPY.signIn)
    expect(email()).toBe('ana.souza@exemplo.com.br')
    await go(SIGN_IN_COPY.forgot)
    expect(email()).toBe('ana.souza@exemplo.com.br')
    type(FORGOT_COPY.email, '')
    await go(FORGOT_COPY.back)
    expect(email()).toBe('')
    // a senha nunca segue
    type(SIGN_IN_COPY.password, 'senha-da-ana')
    await go(SIGN_IN_COPY.signUp)
    expect((screen.getByLabelText(/^Senha/) as HTMLInputElement).value).toBe('')
  })

  // Sem o campo na tela (o passo do código, o "link enviado"), segue o e-mail que ela enviou.
  test('do passo do código ao "Esqueci minha senha": o e-mail do cadastro, e não o digitado antes no "Entrar"', async () => {
    replies['/conta/cadastro'] = { body: { ok: true } }
    renderGate()
    const email = () => (screen.getByLabelText(/^E-mail/) as HTMLInputElement).value
    type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
    await go(SIGN_IN_COPY.signUp)
    type(SIGN_UP_COPY.name, 'Ana Souza')
    type(SIGN_UP_COPY.email, 'ana.souza@exemplo.com.br')
    type(/^Senha/, 'senha-boa-123')
    await click(SIGN_UP_COPY.submit)
    expect(title(SIGN_UP_COPY.codeTitle)).toBeTruthy()
    await go(SIGN_UP_COPY.forgot)
    expect(email()).toBe('ana.souza@exemplo.com.br')
  })

  test('do "link enviado" de volta ao "Entrar": o e-mail para onde o link foi', async () => {
    replies['/api/users/forgot-password'] = { body: { message: 'ok' } }
    renderGate()
    type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
    await go(SIGN_IN_COPY.forgot)
    type(FORGOT_COPY.email, 'ana.souza@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(title(FORGOT_COPY.sentTitle)).toBeTruthy()
    await go(FORGOT_COPY.back)
    expect((screen.getByLabelText(/^E-mail/) as HTMLInputElement).value).toBe(
      'ana.souza@exemplo.com.br',
    )
  })

  test('entrou: a junção e a Entrega aberta de novo', async () => {
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    renderGate()
    type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
    type(SIGN_IN_COPY.password, 'senha-da-ana')
    await act(async () =>
      fireEvent.click(
        screen
          .getAllByRole('button', { name: SIGN_IN_COPY.submit })
          .find((button) => button.getAttribute('type') === 'submit')!,
      ),
    )
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/checkout/entrega'))
    expect(flow.order).toEqual(['junção', 'página /checkout/entrega'])
  })

  test('criou a conta pelo código: a Entrega aberta de novo', async () => {
    replies['/conta/cadastro'] = { body: { ok: true } }
    replies['/conta/codigo'] = { body: { ok: true } }
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    renderGate()
    await go(SIGN_IN_COPY.signUp)
    type(SIGN_UP_COPY.name, 'Ana Souza')
    type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
    type(/^Senha/, 'senha-boa-123')
    await click(SIGN_UP_COPY.submit)
    expect(document.activeElement).toBe(title(SIGN_UP_COPY.codeTitle))
    type(SIGN_UP_COPY.code, '123456')
    await click(SIGN_UP_COPY.confirm)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledWith('/checkout/entrega'))
  })

  describe('cadastro por confirmar nesta aba (a página recarregada no passo do código)', () => {
    const pending = () =>
      sessionStorage.setItem(
        PENDING_SIGN_UP_KEY,
        JSON.stringify({ name: 'Ana Souza', email: 'ana@exemplo.com.br' }),
      )

    test('abre no passo do código, sem tirar o foco de onde está (também no StrictMode)', () => {
      pending()
      withAuth(
        <StrictMode>
          <h1>Entrega</h1>
          <AccountGate redirect="/checkout/entrega" />
        </StrictMode>,
      )
      expect(title(SIGN_UP_COPY.codeTitle)).toBeTruthy()
      expect(screen.getByLabelText(/^Senha/)).toBeTruthy()
      expect(document.activeElement).toBe(document.body)
    })

    test('"Entrar" e "Esqueci minha senha" do passo trocam no lugar, com o foco no título novo', async () => {
      pending()
      renderGate()
      await go(SIGN_UP_COPY.signIn)
      expect(document.activeElement).toBe(title(SIGN_IN_COPY.title))
      await go(SIGN_IN_COPY.signUp)
      expect(document.activeElement).toBe(title(SIGN_UP_COPY.codeTitle))
      await go(SIGN_UP_COPY.forgot)
      expect(document.activeElement).toBe(title(FORGOT_COPY.title))
    })

    test('"Corrigir o e-mail": o formulário do cadastro, com o foco no título dele', async () => {
      pending()
      renderGate()
      await go(SIGN_UP_COPY.changeEmail)
      expect(document.activeElement).toBe(title(SIGN_UP_COPY.title))
    })
  })

  test('esqueci a senha: o link pedido, e a volta ao "Entrar"', async () => {
    replies['/api/users/forgot-password'] = { body: { ok: true } }
    renderGate()
    await go(SIGN_IN_COPY.forgot)
    type(FORGOT_COPY.email, 'ana@exemplo.com.br')
    await click(FORGOT_COPY.submit)
    expect(sent('/api/users/forgot-password')).toEqual([
      { email: 'ana@exemplo.com.br', turnstileToken: HUMAN },
    ])
    await go(FORGOT_COPY.back)
    expect(document.activeElement).toBe(title(SIGN_IN_COPY.title))
  })

  test('acessibilidade (axe) em cada vista, com os erros à mostra', async () => {
    const { container } = renderGate()
    for (const [link, submit] of [
      [null, SIGN_IN_COPY.submit],
      [SIGN_IN_COPY.signUp, SIGN_UP_COPY.submit],
      [SIGN_UP_COPY.signIn, null],
      [SIGN_IN_COPY.forgot, FORGOT_COPY.submit],
    ] as const) {
      if (link) await go(link)
      if (submit)
        await act(async () =>
          fireEvent.submit(container.querySelector('[data-slot="account-gate"] form')!),
        )
      expect(await axeViolations(container)).toEqual([])
    }
  })
})

describe('acertos pequenos dos formulários da conta', () => {
  const LINKS = { href: '/x' }
  const signIn = () => (
    <SignInForm titleAs="h1" redirect="/account" links={{ signUp: LINKS, forgot: LINKS }} />
  )
  const signUp = () => (
    <SignUpForm titleAs="h1" redirect="/account" links={{ signIn: LINKS, forgot: LINKS }} />
  )
  const never = new Promise<never>(() => {})

  // Todo campo da conta é obrigatório, e o leitor de tela diz isso (não há campo opcional nelas).
  test.each([
    ['Entrar', signIn],
    ['Criar conta', signUp],
    ['Esqueci minha senha', () => <ForgotPasswordForm titleAs="h1" links={{ signIn: LINKS }} />],
    ['Nova senha', () => <ResetPasswordForm />],
    [
      'Minha conta',
      () => <AccountSettings account={{ id: 9, name: 'Ana Souza', email: 'ana@exemplo.com.br' }} />,
    ],
  ])('%s: cada campo diz que é obrigatório', async (_name, node) => {
    // A nova senha só mostra os campos com o token do link.
    window.history.replaceState(null, '', '/reset-password#token=abc')
    const { container } = withAuth(node())
    await waitFor(() => expect(container.querySelectorAll('input').length).toBeGreaterThan(0))
    for (const field of container.querySelectorAll('input'))
      expect(field.getAttribute('aria-required'), field.id).toBe('true')
    window.history.replaceState(null, '', '/')
  })

  // O erro de quem só saiu do campo fica no campo: o resumo, que toma o foco, é do envio (antes
  // dele, o Tab do nome ao e-mail cairia no resumo).
  test.each([
    ['Entrar', signIn],
    ['Criar conta', signUp],
    ['Esqueci minha senha', () => <ForgotPasswordForm titleAs="h1" links={{ signIn: LINKS }} />],
    ['Nova senha', () => <ResetPasswordForm />],
    [
      'Minha conta',
      () => <AccountSettings account={{ id: 9, name: 'Ana Souza', email: 'ana@exemplo.com.br' }} />,
    ],
  ])('%s: sair de um campo com erro, antes de enviar, não abre o resumo', async (_name, node) => {
    window.history.replaceState(null, '', '/reset-password#token=abc')
    const { container } = withAuth(node())
    await waitFor(() => expect(container.querySelectorAll('input').length).toBeGreaterThan(0))
    const fields = [...container.querySelectorAll('input')]
    for (const field of fields) {
      fireEvent.change(field, { target: { value: '' } })
      fireEvent.blur(field)
    }
    await waitFor(() =>
      expect(fields.filter((field) => field.getAttribute('aria-invalid') === 'true')).toHaveLength(
        fields.length,
      ),
    )
    expect(screen.queryAllByText('Corrija os campos marcados:')).toEqual([])
    window.history.replaceState(null, '', '/')
  })

  test('Criar conta, passo do código: o campo do código é obrigatório e não corta o que é colado', async () => {
    replies['/conta/cadastro'] = { body: { ok: true } }
    replies['/conta/codigo'] = { body: { ok: true } }
    replies['/api/users/login'] = { body: { user: ACCOUNT } }
    withAuth(signUp())
    type(SIGN_UP_COPY.name, 'Ana Souza')
    type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
    type(/^Senha/, 'senha-boa-123')
    await click(SIGN_UP_COPY.submit)
    const code = screen.getByLabelText(SIGN_UP_COPY.code)
    expect(code.getAttribute('aria-required')).toBe('true')
    // O código colado do e-mail com um espaço na frente: um teto de 6 cortaria o último número.
    expect(code.getAttribute('maxlength')).toBeNull()
    type(SIGN_UP_COPY.code, ' 123456 ')
    await click(SIGN_UP_COPY.confirm)
    await waitFor(() => expect(sent('/conta/codigo')).toHaveLength(1))
    expect(sent('/conta/codigo')[0]).toMatchObject({ code: '123456' })
  })

  // O botão troca o texto por "Enviando…", mas o leitor de tela não relê o botão em foco: a
  // região viva diz.
  test.each([
    [
      'Entrar',
      signIn,
      '/api/users/login',
      SIGN_IN_COPY.submit,
      () => {
        type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
        type(SIGN_IN_COPY.password, 'senha-da-ana')
      },
    ],
    [
      'Criar conta',
      signUp,
      '/conta/cadastro',
      SIGN_UP_COPY.submit,
      () => {
        type(SIGN_UP_COPY.name, 'Ana Souza')
        type(SIGN_UP_COPY.email, 'ana@exemplo.com.br')
        type(/^Senha/, 'senha-boa-123')
      },
    ],
    [
      'Esqueci minha senha',
      () => <ForgotPasswordForm titleAs="h1" links={{ signIn: LINKS }} />,
      '/api/users/forgot-password',
      FORGOT_COPY.submit,
      () => {
        type(FORGOT_COPY.email, 'ana@exemplo.com.br')
      },
    ],
  ] as const)(
    '%s: enquanto envia, "Enviando…" numa região viva que já estava na tela',
    async (_name, node, url, submit, fill) => {
      replies[url] = never
      withAuth(node())
      const announced = () => status().includes('Enviando…')
      expect(announced()).toBe(false)
      const regions = screen.getAllByRole('status').length
      fill()
      await click(submit)
      await waitFor(() => expect(announced()).toBe(true))
      expect(screen.getAllByRole('status').length).toBe(regions)
    },
  )

  // Só a recusa das credenciais (401) é "e-mail ou senha incorretos".
  test.each([403, 400, 404])(
    'Entrar: a recusa %i sem frase da loja não é "e-mail ou senha incorretos"',
    async (code) => {
      replies['/api/users/login'] = { status: code, body: { errors: [{ message: 'Forbidden' }] } }
      withAuth(signIn())
      type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
      type(SIGN_IN_COPY.password, 'senha-da-ana')
      await click(SIGN_IN_COPY.submit)
      await waitFor(() => expect(status()).toEqual([ACCOUNT_API_COPY.unavailable]))
    },
  )

  // A página que não saiu depois de entrar (a recarga cancelada, a volta pelo histórico à
  // página guardada pelo navegador): o botão não fica preso em "Enviando…".
  const pageShown = (persisted: boolean) =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }))
  test.each([
    ['a página guardada volta do histórico', () => pageShown(true)],
    ['a recarga não acontece no prazo', () => vi.advanceTimersByTime(LEAVING_TIMEOUT_MS)],
  ])('Entrar: entrou e %s: o botão volta a valer', async (_case, happen) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      replies['/api/users/login'] = { body: { user: ACCOUNT } }
      withAuth(signIn())
      type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
      type(SIGN_IN_COPY.password, 'senha-da-ana')
      await click(SIGN_IN_COPY.submit)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      const button = screen.getByRole('button', { name: /Entrar|Enviando/ })
      expect(flow.reload).toHaveBeenCalled()
      expect(button.getAttribute('aria-busy')).toBe('true')
      // O `pageshow` da carga comum (a página ainda terminando de carregar) não solta o botão.
      act(() => void pageShown(false))
      act(() => void vi.advanceTimersByTime(LEAVING_TIMEOUT_MS - 1))
      expect(button.getAttribute('aria-busy')).toBe('true')
      act(() => void happen())
      expect(button.getAttribute('aria-busy')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  // A senha já foi salva e a conta já entrou: o token do link está gasto. O 2º clique só leva
  // ao destino de novo, sem pedir a troca outra vez (o servidor diria "link já usado").
  test('Nova senha: salvou, a página não saiu e ela clica de novo: segue ao destino, sem 2º pedido', async () => {
    replies['/api/users/reset-password'] = [
      { body: { user: ACCOUNT } },
      { status: 403, body: { errors: [{ message: 'Token is either invalid or has expired.' }] } },
    ]
    window.history.replaceState(null, '', '/reset-password#token=abc')
    withAuth(<ResetPasswordForm />)
    await waitFor(() => expect(window.location.hash).toBe(''))
    type(/^Nova senha/, 'senha-nova-123')
    await click(RESET_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledTimes(1))
    const button = screen.getByRole('button', { name: /Enviando/ })
    expect(status()).toContain('Enviando…')
    act(() => void pageShown(true))
    expect(button.getAttribute('aria-busy')).toBeNull()
    await click(RESET_COPY.submit)
    await waitFor(() => expect(flow.reload).toHaveBeenCalledTimes(2))
    expect(sent('/api/users/reset-password')).toHaveLength(1)
    expect(screen.queryByText(RESET_COPY.expired)).toBeNull()
    window.history.replaceState(null, '', '/')
  })

  test('Minha conta: enquanto salva o nome, "Enviando…" na região viva do formulário', async () => {
    replies['/api/users/9'] = never
    withAuth(
      <AccountSettings account={{ id: 9, name: 'Ana Souza', email: 'ana@exemplo.com.br' }} />,
    )
    expect(status()).not.toContain('Enviando…')
    await click(SETTINGS_COPY.saveName)
    await waitFor(() => expect(status()).toContain('Enviando…'))
  })

  // O e-mail comprido dentro do aviso (o "Pronto. O e-mail da conta agora é …") quebra de linha.
  test('o aviso do formulário quebra o texto sem espaço (320 px)', async () => {
    replies['/api/users/login'] = { status: 401, body: {} }
    withAuth(signIn())
    type(SIGN_IN_COPY.email, 'ana@exemplo.com.br')
    type(SIGN_IN_COPY.password, 'senha-da-ana')
    await click(SIGN_IN_COPY.submit)
    const notice = await screen.findByText(LOGIN_REFUSED)
    expect(notice.className).toContain('wrap-anywhere')
  })
})

describe('acessibilidade (axe), com os erros à mostra', () => {
  const LINKS = { href: '/x' }
  test.each([
    [
      'Entrar',
      () => (
        <SignInForm titleAs="h1" redirect="/account" links={{ signUp: LINKS, forgot: LINKS }} />
      ),
      SIGN_IN_COPY.submit,
    ],
    [
      'Criar conta',
      () => (
        <SignUpForm titleAs="h1" redirect="/account" links={{ signIn: LINKS, forgot: LINKS }} />
      ),
      SIGN_UP_COPY.submit,
    ],
    [
      'Esqueci minha senha',
      () => <ForgotPasswordForm titleAs="h1" links={{ signIn: LINKS }} />,
      FORGOT_COPY.submit,
    ],
    [
      'Minha conta',
      () => <AccountSettings account={{ id: 9, name: '', email: 'ana@exemplo.com.br' }} />,
      SETTINGS_COPY.saveName,
    ],
  ] as const)('%s', async (_, node, submit) => {
    const { container } = withAuth(node())
    expect(await axeViolations(container)).toEqual([])
    await click(submit)
    expect(await axeViolations(container)).toEqual([])
  })

  test('Nova senha', async () => {
    window.history.replaceState(null, '', '/reset-password#token=abc')
    const { container } = withAuth(<ResetPasswordForm />)
    await waitFor(() => expect(window.location.hash).toBe(''))
    await click(RESET_COPY.submit)
    expect(await axeViolations(container)).toEqual([])
    window.history.replaceState(null, '', '/')
  })
})
