import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ACCOUNT_NAV_COPY, AccountNav } from '@/components/AccountNav'
import { forgetSignOut, signOutRequest } from '@/components/Account/signOutRequest'
import { PENDING_JOIN_KEY } from '@/components/Cart/useJoinGuestCart'
import { SIGN_OUT_EARLY } from '@/lib/auth/signOutCookie'
import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Lote da parte 3 (D-0052): o menu da conta em português (T66), e o "Sair" é um botão que já pede a
 * saída ao servidor e abre /logout numa carga nova, que diz o que houve (um link de fora só pergunta).
 */
const nav = vi.hoisted(() => ({ pathname: '/account' }))
const assign = vi.fn<(href: string) => void>()
const fetchMock = vi.fn(async () => new Response('{}'))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
}))

beforeEach(() => {
  assign.mockReset()
  fetchMock.mockClear()
  vi.stubGlobal('location', { ...window.location, assign })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  forgetSignOut()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AccountNav', () => {
  // Sem "Endereços" (escolha do dono, 21/12/2026, P-1321): o checkout não usa endereço salvo
  // (P-1301), e a tela era a do modelo, em inglês.
  test('os caminhos da conta, em português', () => {
    render(<AccountNav />)
    expect(
      screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      [ACCOUNT_NAV_COPY.settings, '/account'],
      [ACCOUNT_NAV_COPY.orders, '/orders'],
    ])
    expect(Object.values(ACCOUNT_NAV_COPY)).toEqual(['Minha conta', 'Meus pedidos', 'Sair'])
  })

  // Carga nova, nunca pelo roteador: ele guardaria as telas da conta para o "Voltar". O pedido vai ao
  // servidor já no clique, e segue mesmo com a página fechando (`keepalive`).
  test('"Sair" pede a saída ao servidor na hora e abre /logout numa carga nova', () => {
    render(<AccountNav />)
    expect(signOutRequest()).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/conta/sair',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        // A resposta deste pedido não pode mexer no login do aparelho.
        headers: expect.objectContaining(SIGN_OUT_EARLY),
      }),
    )
    expect(assign).toHaveBeenCalledExactlyOnceWith('/logout')
    expect(signOutRequest()).toBe('conta')
  })

  // A aba pode fechar antes de a /logout abrir, com a conta já fora no servidor.
  test('"Sair" já tira do aparelho o CEP, a Entrega e as junções guardadas', () => {
    localStorage.setItem('frete', '{}')
    localStorage.setItem(PENDING_JOIN_KEY, '[]')
    sessionStorage.setItem('checkout', '{}')
    sessionStorage.setItem('checkout_entrega', '{}')
    render(<AccountNav />)
    fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
    expect([localStorage.getItem('frete'), localStorage.getItem(PENDING_JOIN_KEY)]).toEqual([
      null,
      null,
    ])
    expect([
      sessionStorage.getItem('checkout'),
      sessionStorage.getItem('checkout_entrega'),
    ]).toEqual([null, null])
  })

  test('sem rede no clique: abre /logout do mesmo jeito, sem erro solto', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      render(<AccountNav />)
      fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(assign).toHaveBeenCalledExactlyOnceWith('/logout')
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  // Na tela de um pedido, "Meus pedidos" é a seção aberta, não a página: o leitor diz "atual",
  // sem o "página", para a cliente não achar que está na lista.
  test.each([
    ['/account', 'Minha conta', 'page'],
    ['/orders', 'Meus pedidos', 'page'],
    ['/orders/K7P-2Q9M', 'Meus pedidos', 'true'],
  ])('em %s, o item aberto leva aria-current (e só ele)', (pathname, label, kind) => {
    nav.pathname = pathname
    render(<AccountNav />)
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current'))
    expect(current.map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      [label, kind],
    ])
    nav.pathname = '/account'
  })

  // O botão de link põe `underline` e o item fechado tira: as duas classes juntas deixavam o
  // sublinhado em todos, e o aberto se distinguia só pela cor e pelo peso (WCAG 1.4.1).
  test.each(['/account', '/orders', '/orders/K7P-2Q9M'])(
    'em %s, só o item aberto fica sublinhado',
    (pathname) => {
      nav.pathname = pathname
      render(<AccountNav />)
      const classes = (a: HTMLElement) => a.className.split(/\s+/)
      for (const link of screen.getAllByRole('link')) {
        const open = link.hasAttribute('aria-current')
        expect([link.textContent, classes(link).includes('underline')]).toEqual([
          link.textContent,
          open,
        ])
        expect(classes(link).includes('no-underline')).toBe(!open)
      }
      nav.pathname = '/account'
    },
  )

  test('"/ordersx" não é Meus pedidos', () => {
    nav.pathname = '/ordersx'
    render(<AccountNav />)
    expect(screen.getAllByRole('link').some((a) => a.hasAttribute('aria-current'))).toBe(false)
    nav.pathname = '/account'
  })

  test('no celular (fileira): os 2 caminhos e "Sair" na mesma lista, num menu com nome', () => {
    render(<AccountNav layout="row" />)
    const menu = screen.getByRole('navigation', { name: 'Minha conta' })
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['Minha conta', 'Meus pedidos', 'Sair'])
    expect(menu.querySelector('hr')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: ACCOUNT_NAV_COPY.signOut }))
    expect(assign).toHaveBeenCalledExactlyOnceWith('/logout')
  })

  test('acessibilidade (axe)', async () => {
    const { container } = render(<AccountNav />)
    expect(await axeViolations(container)).toEqual([])
  })
})
