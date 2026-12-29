import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { LOGOUT_COPY, LogoutPage } from '@/app/(app)/logout/LogoutPage'
import { PENDING_SIGN_UP_KEY } from '@/components/Account/pendingSignUp'
import { forgetSignOut, markSignOut, signOutRequest } from '@/components/Account/signOutRequest'
import { PENDING_JOIN_KEY } from '@/components/Cart/useJoinGuestCart'
import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Passo 3.6.4 (P-1143, P-1317): sair da conta, em português. Saiu: o carrinho do aparelho
 * (`clearSession` do plugin), os dados do checkout desta aba e o CEP do frete saem do navegador.
 * Já tinha saído: com a conta ainda na tela (sessão vencida, saiu noutra aba), sai tudo também;
 * o visitante que abriu /logout não perde o carrinho dele. Não saiu (rede, servidor): nada sai,
 * e "Tentar de novo".
 */
const shell = vi.hoisted(() => ({
  logout: vi.fn<() => Promise<'signedOut' | 'alreadyOut'>>(),
  clearSession: vi.fn(),
  cart: undefined as undefined | { id: number },
  user: null as null | undefined | { id: number },
}))
vi.mock('@/providers/Auth', () => ({ useAuth: () => ({ logout: shell.logout, user: shell.user }) }))
vi.mock('@payloadcms/plugin-ecommerce/client/react', () => ({
  useEcommerce: () => ({ clearSession: shell.clearSession }),
  useCart: () => ({ cart: shell.cart }),
}))

const CHECKOUT = JSON.stringify({ version: 3, account: 9, email: 'ana@exemplo.com.br' })
const FRETE = JSON.stringify({ cep: '20040020', servico: 'pac' })
/** Uma junção do carrinho que falhou: o id e o segredo do carrinho de convidado (P-1163). */
const PENDING = JSON.stringify([
  { cartID: '41', secret: 'segredo-do-convidado', userID: '9', savedAt: Date.now() },
])

/** Um cadastro que esperava o código nesta aba: o nome e o e-mail de quem o começou. */
const SIGN_UP = JSON.stringify({ name: 'Ana Souza', email: 'ana@exemplo.com.br' })

beforeEach(() => {
  shell.logout.mockReset()
  shell.clearSession.mockReset()
  shell.user = null
  shell.cart = undefined
  forgetSignOut()
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  sessionStorage.setItem('checkout', CHECKOUT)
  localStorage.setItem('frete', FRETE)
  localStorage.setItem(PENDING_JOIN_KEY, PENDING)
  sessionStorage.setItem(PENDING_SIGN_UP_KEY, SIGN_UP)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const status = () => screen.getByRole('status').textContent
const deviceDataGone = () => {
  expect(shell.clearSession).toHaveBeenCalledTimes(1)
  expect(sessionStorage.getItem('checkout')).toBeNull()
  expect(localStorage.getItem('frete')).toBeNull()
  // O segredo do carrinho de convidado não fica para quem usar o navegador depois.
  expect(localStorage.getItem(PENDING_JOIN_KEY)).toBeNull()
  expect(sessionStorage.getItem(PENDING_SIGN_UP_KEY)).toBeNull()
}
const deviceDataKept = () => {
  expect(shell.clearSession).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
  expect(localStorage.getItem('frete')).toBe(FRETE)
  expect(localStorage.getItem(PENDING_JOIN_KEY)).toBe(PENDING)
  expect(sessionStorage.getItem(PENDING_SIGN_UP_KEY)).toBe(SIGN_UP)
}
/** O "Sair" do menu da conta: deixa o pedido no cookie e abre a tela, que sai sozinha. */
const leaveFromMenu = () => {
  markSignOut('conta')
  return render(<LogoutPage />)
}
const nextLinks = () =>
  screen.queryAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])

describe('LogoutPage', () => {
  test('o título e a região viva desde o 1º render; enquanto sai, "Saindo…"', () => {
    shell.logout.mockImplementation(() => new Promise(() => {}))
    leaveFromMenu()
    expect(screen.getByRole('heading', { level: 1, name: LOGOUT_COPY.title })).toBeTruthy()
    expect(status()).toBe(LOGOUT_COPY.leaving)
    expect(nextLinks()).toEqual([])
  })

  test('saiu: o aviso, os dados do aparelho saem e os caminhos seguintes (vitrine e entrar)', async () => {
    shell.logout.mockResolvedValue('signedOut')
    leaveFromMenu()
    await settle()
    expect(status()).toBe(LOGOUT_COPY.signedOut)
    deviceDataGone()
    expect(nextLinks()).toEqual([
      [LOGOUT_COPY.shop, '/shop'],
      [LOGOUT_COPY.signIn, '/login'],
    ])
  })

  test('já tinha saído (visitante que abriu a tela): o aviso dele, e o carrinho do visitante fica', async () => {
    shell.logout.mockResolvedValue('alreadyOut')
    render(<LogoutPage />)
    fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.confirm }))
    await settle()
    expect(status()).toBe(LOGOUT_COPY.alreadyOut)
    deviceDataKept()
  })

  // O clique no menu já tirou a conta no servidor: a tela, que pede de novo, conclui a mesma saída.
  test('pelo menu, com a conta já fora no servidor: "você saiu", e os dados saem', async () => {
    shell.logout.mockResolvedValue('alreadyOut')
    leaveFromMenu()
    await settle()
    expect(status()).toBe(LOGOUT_COPY.signedOut)
    deviceDataGone()
  })

  test('já tinha saído com a conta ainda na tela (venceu, saiu noutra aba): os dados saem', async () => {
    shell.user = { id: 9 }
    shell.logout.mockResolvedValue('alreadyOut')
    render(<LogoutPage />)
    fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.confirm }))
    await settle()
    expect(status()).toBe(LOGOUT_COPY.alreadyOut)
    deviceDataGone()
  })

  test('não saiu (rede ou servidor): nada sai do aparelho; "Tentar de novo" sai', async () => {
    shell.logout.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    leaveFromMenu()
    await settle()
    expect(status()).toBe(LOGOUT_COPY.failed)
    deviceDataKept()
    expect(nextLinks()).toEqual([])

    shell.logout.mockResolvedValue('signedOut')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.retry })))
    await settle()
    expect(status()).toBe(LOGOUT_COPY.signedOut)
    deviceDataGone()
    expect(screen.queryByRole('button', { name: LOGOUT_COPY.retry })).toBeNull()
  })

  // O clique já tirou a conta, e a 1ª resposta da tela se perdeu: o carrinho e o CEP não podem ficar.
  test('não respondeu, e no "Tentar de novo" a conta já estava fora: os dados saem', async () => {
    shell.logout
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue('alreadyOut')
    leaveFromMenu()
    await settle()
    deviceDataKept()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.retry })))
    await settle()
    expect(status()).toBe(LOGOUT_COPY.signedOut)
    deviceDataGone()
  })

  // O pedido fica aberto até a resposta: quem aperta "Voltar" antes dela tem a saída concluída
  // (tests/int/stored-page-guard.int.spec.tsx). Com a resposta, também a falha, a loja volta ao normal.
  test.each([
    ['pelo menu', true],
    ['pela pergunta, com a conta na tela', false],
  ])('%s: o pedido de sair fica aberto até a resposta', async (_, menu) => {
    shell.user = { id: 9 }
    let reply = (_: 'signedOut') => {}
    shell.logout.mockImplementation(() => new Promise((resolve) => (reply = resolve)))
    if (menu) leaveFromMenu()
    else {
      render(<LogoutPage />)
      fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.confirm }))
    }
    await settle()
    expect(signOutRequest()).toBe('conta')
    await act(async () => reply('signedOut'))
    await settle()
    expect(signOutRequest()).toBeUndefined()
  })

  // O `/me` ainda não respondeu: pode haver conta. Sem o pedido aberto, o "Voltar" a mostraria.
  test('pela pergunta, sem saber ainda quem está logado: o pedido também fica aberto', async () => {
    shell.user = undefined
    shell.logout.mockImplementation(() => new Promise(() => {}))
    render(<LogoutPage />)
    fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.confirm }))
    await settle()
    expect(signOutRequest()).toBe('duvida')
  })

  // Pode ser uma visitante: o carrinho dela só existe neste aparelho. O CEP, a Entrega e as
  // junções guardadas podem ser de quem saiu.
  test('a tela que retoma um pedido na dúvida, e já não havia conta: o carrinho fica, o resto sai', async () => {
    markSignOut('duvida')
    shell.logout.mockResolvedValue('alreadyOut')
    render(<LogoutPage />)
    await settle()
    expect(status()).toBe(LOGOUT_COPY.alreadyOut)
    expect(shell.clearSession).not.toHaveBeenCalled()
    expect([
      localStorage.getItem('frete'),
      sessionStorage.getItem('checkout'),
      localStorage.getItem(PENDING_JOIN_KEY),
      sessionStorage.getItem(PENDING_SIGN_UP_KEY),
    ]).toEqual([null, null, null, null])
  })

  // A página abre de novo para sair: a leitura do carrinho da conta pode responder depois da saída.
  test('o carrinho da conta que chega depois de sair também sai; antes de sair, fica', async () => {
    let reply = (_: 'signedOut') => {}
    shell.logout.mockImplementation(() => new Promise((resolve) => (reply = resolve)))
    shell.cart = { id: 1 }
    const view = leaveFromMenu()
    await settle()
    expect(shell.clearSession).not.toHaveBeenCalled()
    await act(async () => reply('signedOut'))
    shell.cart = undefined
    view.rerender(<LogoutPage />)
    expect(shell.clearSession).toHaveBeenCalledTimes(1)
    shell.cart = { id: 1 }
    view.rerender(<LogoutPage />)
    expect(shell.clearSession).toHaveBeenCalledTimes(2)
  })

  // Quem aperta "Voltar" cancela o pedido no ar, e isso chega aqui como falha: o pedido de sair só fecha
  // se a página continua aberta, senão a saída nunca terminaria.
  test('não saiu: o pedido só fecha com a tela ainda aberta, e aí ninguém fica preso nela', async () => {
    vi.useFakeTimers()
    try {
      shell.logout.mockRejectedValue(new Error('503'))
      leaveFromMenu()
      await act(async () => vi.advanceTimersByTimeAsync(0))
      expect(status()).toBe(LOGOUT_COPY.failed)
      expect(signOutRequest()).toBe('conta')
      await act(async () => vi.advanceTimersByTimeAsync(500))
      expect(signOutRequest()).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  // Com internet lenta, a página ainda fica viva até a outra responder: mais que os 500 ms.
  test('a página já está saindo quando o pedido falha: ele fica aberto', async () => {
    vi.useFakeTimers()
    try {
      let fail = (_: Error) => {}
      shell.logout.mockImplementation(() => new Promise((_, reject) => (fail = reject)))
      leaveFromMenu()
      window.dispatchEvent(new Event('beforeunload'))
      await act(async () => fail(new Error('cancelado')))
      await act(async () => vi.advanceTimersByTimeAsync(5_000))
      expect(signOutRequest()).toBe('conta')
    } finally {
      vi.useRealTimers()
    }
  })

  // No `next dev` o efeito roda 2 vezes: a 2ª saída diria "já tinha saído".
  test('no StrictMode sai uma vez só', async () => {
    shell.logout.mockResolvedValue('signedOut')
    markSignOut('conta')
    render(
      <StrictMode>
        <LogoutPage />
      </StrictMode>,
    )
    await settle()
    expect(shell.logout).toHaveBeenCalledTimes(1)
    expect(status()).toBe(LOGOUT_COPY.signedOut)
  })

  test.each([
    ['saiu', () => shell.logout.mockResolvedValue('signedOut')],
    ['não saiu', () => shell.logout.mockRejectedValue(new Error('503'))],
  ])('acessibilidade (axe): %s', async (_, setup) => {
    setup()
    const { container } = leaveFromMenu()
    await settle()
    expect(await axeViolations(container)).toEqual([])
  })

  // D-0052 (lote da parte 3, D4): aberta por um link (outro site, favorito, endereço digitado),
  // a tela não sai sozinha: pergunta, e sai só com o clique.
  test('aberta por link: pergunta, não sai; "Sair da conta" sai', async () => {
    shell.logout.mockResolvedValue('signedOut')
    render(<LogoutPage />)
    await settle()
    expect(shell.logout).not.toHaveBeenCalled()
    expect(screen.getByText(LOGOUT_COPY.ask)).toBeTruthy()
    expect(status()).toBe('')
    deviceDataKept()
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: LOGOUT_COPY.confirm })),
    )
    await settle()
    expect(shell.logout).toHaveBeenCalledTimes(1)
    expect(status()).toBe(LOGOUT_COPY.signedOut)
    deviceDataGone()
  })

  test('o pedido do menu vale uma vez: a tela aberta de novo pergunta', async () => {
    shell.logout.mockResolvedValue('signedOut')
    leaveFromMenu()
    await settle()
    cleanup()
    render(<LogoutPage />)
    await settle()
    expect(shell.logout).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: LOGOUT_COPY.confirm })).toBeTruthy()
  })

  test('acessibilidade (axe): a pergunta', async () => {
    const { container } = render(<LogoutPage />)
    await settle()
    expect(await axeViolations(container)).toEqual([])
  })
})
